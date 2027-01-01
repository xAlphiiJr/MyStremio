-- With "ASS styling" off (sub-ass-override=strip) mpv joins the plain text of all lines shown at a moment. Typeset
-- files draw one line on several layers (border, text), so it would appear twice. mpv has no option for that:
-- this script hides mpv's own text of such tracks and draws it once, in the look of the sub-* settings.
-- Loaded by player.rs (Windows) and Player.kt (Android).
local STYLE = {
  'font', 'color', 'outline-color', 'back-color', 'border-style', 'margin-x', 'justify', 'blur', 'bold', 'italic',
}
-- mpv scales these with sub-scale.
local SCALED = { 'font-size', 'outline-size', 'shadow-offset', 'spacing' }
local overlay = mp.create_osd_overlay('ass-events')
local active, shown = false, nil

-- The text of one ASS line without tags and drawings.
local function plain(text)
  local out, drawing = {}, false
  for before, tags, after in (text .. '{}'):gmatch('([^{]*)({[^}]*})()') do
    if not drawing then out[#out + 1] = before end
    for mode in tags:gmatch('\\p(%d+)') do drawing = tonumber(mode) > 0 end
  end
  return (table.concat(out):gsub('\\[Nn]', '\n'):gsub('\\h', ' '):gsub('^%s+', ''):gsub('%s+$', ''))
end

local function draw()
  if not active then return end
  local lines, seen = {}, {}
  for line in (mp.get_property('sub-text/ass-full') or ''):gmatch('[^\n]+') do
    -- Layer, Start, End, Style, Name, three margins, Effect, then the text, which may hold commas.
    local text = plain(line:match('^Dialogue: ' .. ('[^,]*,'):rep(9) .. '(.*)$') or '')
    if text ~= '' and not seen[text] then
      seen[text] = true
      lines[#lines + 1] = text
    end
  end
  local data = ''
  if #lines > 0 then
    -- U+2060 keeps libass from reading a backslash of the text as a tag.
    local text = table.concat(lines, '\n'):gsub('\\', '\\\226\129\160'):gsub('{', '\\{'):gsub('\n', '\\N')
    local w, h = mp.get_osd_size()
    overlay.res_y = 720
    overlay.res_x = (w and h and h > 0) and math.floor(720 * w / h + 0.5) or 1280
    -- mpv lays its own text out on a height of 288, with the margin in whole units.
    local margin = math.floor(math.floor(mp.get_property_number('sub-margin-y', 34) * 0.4) * mp.get_property_number('sub-scale', 1) + 0.5) / 0.4
    local y = (720 - margin) * mp.get_property_number('sub-pos', 100) / 100
    data = ('{\\an2\\q0\\pos(%d,%.2f)}'):format(overlay.res_x / 2, y) .. text
  end
  local key = data .. overlay.res_x
  if key == shown then return end
  shown = key
  overlay.data = data
  -- Empty between lines, not removed: mpv loads the fonts anew for each new overlay, which takes up to a second.
  overlay:update()
end

local function style()
  if not active then return end
  for _, name in ipairs(STYLE) do
    local value = mp.get_property('sub-' .. name)
    if value and value ~= mp.get_property('osd-' .. name) then mp.set_property('osd-' .. name, value) end
  end
  local scale = mp.get_property_number('sub-scale', 1)
  for _, name in ipairs(SCALED) do
    local value = mp.get_property_number('sub-' .. name)
    if value then mp.set_property_number('osd-' .. name, value * scale) end
  end
  draw()
end

local function check()
  local codec = mp.get_property('current-tracks/sub/codec')
  local on = (codec == 'ass' or codec == 'ssa') and mp.get_property('sub-ass-override') == 'strip'
  if on ~= active then
    active = on
    mp.set_property_bool('sub-visibility', not on)
    if not on then
      shown = nil
      overlay:remove()
    end
  end
  style()
end

mp.observe_property('current-tracks/sub/codec', 'string', check)
mp.observe_property('sub-ass-override', 'string', check)
mp.observe_property('sub-text/ass-full', 'string', draw)
mp.observe_property('osd-dimensions', 'native', draw)
mp.observe_property('sub-pos', 'number', draw)
mp.observe_property('sub-scale', 'number', style)
for _, name in ipairs(SCALED) do mp.observe_property('sub-' .. name, 'number', style) end
for _, name in ipairs(STYLE) do mp.observe_property('sub-' .. name, 'string', style) end
