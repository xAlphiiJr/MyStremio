#!/usr/bin/env python3
"""Dev-only UI harness: runs build/app in headless Chrome at 1920x1080 against mocked Stremio addons.

  python3 test/ui/harness.py <script.json> [out_dir]

The script is a list of steps: {"key": "Down"} (Left/Right/Up/Down/Enter/Back/Play), {"wait": ms},
{"shot": "name"}, {"hash": "#/..."}, {"eval": "js"}, {"log": "js expression"}.
Every network request is answered here: catalogs, metas and streams of the default addons are fake,
pictures are generated, the stream is a local test video. Nothing reaches the internet.
"""
import hashlib, http.server, io, json, os, re, socketserver, subprocess, sys, threading
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
APP = os.path.join(ROOT, 'build', 'app')
VIDEO = '/tmp/sample.mp4'
KEYS = {'Left': 37, 'Up': 38, 'Right': 39, 'Down': 40, 'Enter': 13, 'Back': 461, 'Play': 415, 'Pause': 19}

GENRES = ['Action', 'Drama', 'Comedy', 'Sci-Fi', 'Thriller', 'Animation', 'Crime', 'Adventure']
NAMES = ['Ava Stone', 'Leo Marsh', 'Mira Holt', 'Jon Reyes', 'Ida Kade', 'Theo Lund', 'Nia Vale', 'Sam Okoro']


def meta(kind, n):
    mid = 'tt%07d' % (1000000 + n + (500 if kind == 'series' else 0))
    m = {
        'id': mid, 'imdb_id': mid, 'type': kind, 'name': ('Series ' if kind == 'series' else 'Movie ') + 'Title %d' % n,
        'poster': 'https://img.mock/poster/%s.jpg' % mid, 'background': 'https://img.mock/bg/%s.jpg' % mid,
        'logo': 'https://img.mock/logo/%s.png' % mid, 'posterShape': 'poster',
        'description': 'A long description of title %d. Somebody wants something, things go wrong, and in the end it all '
                       'comes together in a way nobody expected, at least not the people in it.' % n,
        'releaseInfo': str(2010 + n % 15) + ('–' if kind == 'series' else ''), 'runtime': '%d min' % (90 + n % 50), 'imdbRating': '%.1f' % (6 + (n % 30) / 10),
        'genres': [GENRES[n % 8], GENRES[(n + 3) % 8]], 'cast': NAMES[n % 4:n % 4 + 4], 'director': [NAMES[(n + 5) % 8]],
        'released': '%d-05-01T00:00:00.000Z' % (2010 + n % 15),
    }
    m['links'] = [{'name': g, 'category': 'Genres', 'url': 'stremio:///discover/x/%s/top?genre=%s' % (kind, g)} for g in m['genres']] + \
        [{'name': c, 'category': 'Cast', 'url': 'stremio:///search?search=' + c.replace(' ', '%20')} for c in m['cast']] + \
        [{'name': d, 'category': 'Directors', 'url': 'stremio:///search?search=' + d.replace(' ', '%20')} for d in m['director']] + \
        [{'name': m['imdbRating'], 'category': 'imdb', 'url': 'https://imdb.com/title/' + mid}]
    if kind == 'series':
        m['videos'] = [{'id': '%s:%d:%d' % (mid, s, e), 'title': 'Episode %d' % e, 'season': s, 'episode': e,
                        'released': '2020-0%d-0%dT00:00:00.000Z' % (s, e % 9 + 1), 'thumbnail': 'https://img.mock/ep/%s_%d_%d.jpg' % (mid, s, e),
                        'overview': 'What happens in episode %d.' % e} for s in (1, 2) for e in range(1, 9)]
    return m


def image(url):
    h = hashlib.md5(url.encode()).digest()
    if '/logo/' in url:
        im = Image.new('RGBA', (600, 200), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle([0, 50, 600, 150], fill=(255, 255, 255, 230)); d.text((20, 80), url.rsplit('/', 1)[-1], fill=(0, 0, 0, 255))
        fmt = 'PNG'
    else:
        size = (1280, 720) if '/bg/' in url or 'background' in url or '/ep/' in url else (300, 444)
        im = Image.new('RGB', size, (h[0] // 2 + 40, h[1] // 2 + 40, h[2] // 2 + 40)); d = ImageDraw.Draw(im)
        d.ellipse([size[0] * .2, size[1] * .2, size[0] * .7, size[1] * .7], fill=(h[3], h[4], h[5]))
        fmt = 'JPEG'
    buf = io.BytesIO(); im.save(buf, fmt); return buf.getvalue(), 'image/png' if fmt == 'PNG' else 'image/jpeg'


def answer(route):
    url = route.request.url
    if url.startswith('http://127.0.0.1'):
        return route.continue_()
    if re.search(r'\.(jpg|png|webp)|img\.mock|metahub|/img$|image\.tmdb', url):
        body, ct = image(url); return route.fulfill(status=200, body=body, headers={'content-type': ct, 'access-control-allow-origin': '*'})
    m = re.search(r'/catalog/(movie|series)/([^/]+?)(/[^/]*)?\.json', url)
    if m:
        kind = m.group(1); off = re.search(r'skip=(\d+)', url); start = int(off.group(1)) if off else 0
        search = re.search(r'search=([^/&.]+)', url)
        n0 = (hash(m.group(2)) % 7) * 3 + start
        metas = [meta(kind, n0 + i) for i in range(20)] if start < 60 else []
        # Like Cinemeta's rows: every other title says "N/A" where its full meta has the IMDb score.
        for i, x in enumerate(metas):
            if i % 2 == 0: x['links'] = [l if l['category'] != 'imdb' else dict(l, name='N/A') for l in x['links']]
        if search: metas = metas[:6]
        return json_reply(route, {'metas': metas})
    m = re.search(r'/meta/(movie|series)/(tt\d+)\.json', url)
    if m:
        n = int(m.group(2)[2:]) - 1000000 - (500 if m.group(1) == 'series' else 0)
        return json_reply(route, {'meta': meta(m.group(1), n)})
    # The IMDb Ratings addon: an episode's score as a stream text.
    m = re.search(r'imdbratings\.kgenovz\.com/stream/series/tt\d+:(\d+):(\d+)\.json', url)
    if m:
        return json_reply(route, {'streams': [{'name': 'IMDb Rating', 'description': '────\n⭐ IMDb: %d.%d/10\n (1,234 votes)' % (7 + int(m.group(1)) % 3, int(m.group(2))),
                                                'externalUrl': 'https://www.imdb.com/title/tt0000001/'}]})
    m = re.search(r'api\.themoviedb\.org/3/tv/\d+/season/(\d+)/episode/(\d+)\?', url)
    if m:
        return json_reply(route, {'name': 'Episode', 'vote_average': 8.1})
    if re.search(r'/stream/', url):
        streams = [{'name': 'Mock\n4K', 'title': 'Title.2160p.DV.HDR10.Atmos.mkv\n💾 12 GB', 'url': 'http://127.0.0.1:%d/sample.mp4' % PORT},
                   {'name': 'Mock\n1080p', 'title': 'Title.1080p.WEB.DD+5.1.mkv\n💾 4 GB', 'url': 'http://127.0.0.1:%d/sample.mp4' % PORT},
                   {'name': 'Mock\n720p', 'title': 'Title.720p.x264.mp4', 'url': 'http://127.0.0.1:%d/sample.mp4' % PORT}]
        return json_reply(route, {'streams': streams})
    # TMDB (with a key set in the app's prefs): the id lookup and the credits, every third person without a photo.
    m = re.search(r'api\.themoviedb\.org/3/find/tt(\d+)', url)
    if m:
        hit = [{'id': int(m.group(1)), 'vote_average': 7.4}]
        return json_reply(route, {'movie_results': hit, 'tv_results': hit})
    m = re.search(r'api\.themoviedb\.org/3/(movie|tv)/(\d+)/(credits|aggregate_credits)', url)
    if m:
        people = NAMES + ['Kai Brandt', 'Lou Ferris', 'Ruth Abara', 'Ezra Quinn']
        photo = lambda i, nm: '/%s.jpg' % nm.replace(' ', '_') if i % 3 != 2 else None
        if m.group(3) == 'aggregate_credits':
            cast = [{'name': nm, 'profile_path': photo(i, nm), 'roles': [{'character': 'Role of ' + nm.split()[0]}], 'total_episode_count': 20 - i} for i, nm in enumerate(people)]
        else:
            cast = [{'name': nm, 'profile_path': photo(i, nm), 'character': 'Role of ' + nm.split()[0], 'order': i} for i, nm in enumerate(people)]
        return json_reply(route, {'cast': cast, 'crew': [{'name': 'Dana Reed', 'job': 'Director', 'profile_path': '/Dana_Reed.jpg'}]})
    m = re.search(r'api\.themoviedb\.org/3/(movie|tv)/(\d+)/external_ids', url)
    if m:
        return json_reply(route, {'imdb_id': 'tt%07d' % (1000000 + int(m.group(2)) % 40 + (500 if m.group(1) == 'tv' else 0))})
    m = re.search(r'api\.themoviedb\.org/3/(movie|tv)/(\d+)\?append_to_response', url)
    if m:
        people = NAMES + ['Kai Brandt', 'Lou Ferris', 'Ruth Abara', 'Ezra Quinn']
        photo = lambda i, nm: '/%s.jpg' % nm.replace(' ', '_') if i % 3 != 2 else None
        tv = m.group(1) == 'tv'
        cast = [{'name': nm, 'profile_path': photo(i, nm), 'character': 'Role of ' + nm.split()[0], 'order': i} for i, nm in enumerate(people)]
        agg = [{'name': nm, 'profile_path': photo(i, nm), 'roles': [{'character': 'Role of ' + nm.split()[0]}], 'total_episode_count': 20 - i} for i, nm in enumerate(people)]
        crew = [{'name': 'Dana Reed', 'job': 'Director', 'department': 'Directing', 'profile_path': '/Dana_Reed.jpg'},
                {'name': 'Rob Hale', 'job': 'Screenplay', 'department': 'Writing', 'profile_path': '/Rob_Hale.jpg'}, {'name': 'Una Pike', 'job': 'Novel', 'department': 'Writing'}]
        sim = [{'id': 100 + i, ('name' if tv else 'title'): 'Similar %d' % i, 'poster_path': '/sim%d.jpg' % i} for i in range(12)]
        return json_reply(route, {'genres': [{'id': 1, 'name': 'Drama'}, {'id': 2, 'name': 'Mystery'}], 'created_by': [{'name': 'Cleo Ward', 'profile_path': '/Cleo_Ward.jpg'}] if tv else [],
                                  'credits': {'cast': cast, 'crew': crew}, 'aggregate_credits': {'cast': agg, 'crew': []}, 'recommendations': {'results': sim}, 'similar': {'results': []}})
    if '/subtitles/' in url:
        return json_reply(route, {'subtitles': []})
    if 'api.strem.io' in url or 'api.stremio' in url:
        return json_reply(route, {'result': None, 'error': {'message': 'offline mock', 'code': 1}})
    return route.fulfill(status=404, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})


def json_reply(route, data):
    route.fulfill(status=200, body=json.dumps(data), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, path):
        if path.startswith('/sample.mp4'): return VIDEO
        return super().translate_path(path)


def serve():
    os.chdir(APP)
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), Quiet); httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd.server_address[1]


def main():
    steps = json.load(open(sys.argv[1])) if sys.argv[1] != '-' else json.load(sys.stdin)
    out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots'
    os.makedirs(out, exist_ok=True)
    if not os.path.exists(VIDEO):
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440',
                        '-t', '120', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '35', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', VIDEO], check=True)
    global PORT
    PORT = serve()
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required'])
        ctx = b.new_context(viewport={'width': 1920, 'height': 1080}, service_workers='block')
        ctx.route('**/*', answer)
        page = ctx.new_page()
        errors = []
        page.on('console', lambda m: errors.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.goto('http://127.0.0.1:%d/index.html' % PORT)
        page.wait_for_timeout(4000)
        for s in steps:
            if 'key' in s:
                for _ in range(s.get('times', 1)):
                    code = KEYS[s['key']]
                    page.evaluate('''c => { var e = new KeyboardEvent("keydown", {bubbles: true, cancelable: true}); Object.defineProperty(e, "keyCode", {get: function () { return c; }});
                      var t = document.activeElement || document.body; if (t.dispatchEvent(e) && c === 13 && t.click && !t.matches("input")) t.click(); }''', code)
                    page.wait_for_timeout(s.get('gap', 250))
            if 'wheel' in s:
                for _ in range(s.get('times', 1)):
                    page.mouse.move(960, 540); page.mouse.wheel(0, s['wheel']); page.wait_for_timeout(s.get('gap', 250))
            if 'hash' in s: page.evaluate('h => location.hash = h', s['hash'])
            if 'eval' in s: page.evaluate(s['eval'])
            if 'log' in s: print('LOG', s['log'], '=>', page.evaluate(s['log']))
            if 'wait' in s: page.wait_for_timeout(s['wait'])
            if 'shot' in s:
                page.wait_for_timeout(400); page.screenshot(path=os.path.join(out, s['shot'] + '.png')); print('shot', s['shot'])
        for e in errors[:30]: print('CONSOLE', e[:300])
        b.close()


if __name__ == '__main__':
    main()
