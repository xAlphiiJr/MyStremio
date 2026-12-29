// Based on
// https://gitlab.com/tbsaunde/windows-named-pipe/-/blob/f4fd29191f0541f85f818885275dc4573d4059ec/src/lib.rs

use std::ffi::{OsStr, OsString};
use std::io::{self, Read, Write};
use std::os::windows::prelude::OsStrExt;
use std::path::Path;
use std::thread;
use std::time::Duration;
use winapi::shared::minwindef::{DWORD, LPCVOID, LPVOID};
use winapi::shared::winerror;
use winapi::um::fileapi::OPEN_EXISTING;
use winapi::um::fileapi::{CreateFileW, FlushFileBuffers, ReadFile, WriteFile};
use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
use winapi::um::namedpipeapi::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, WaitNamedPipeW,
};
use winapi::um::winbase::{
    FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX, PIPE_READMODE_BYTE,
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};
use winapi::um::winnt::{FILE_ATTRIBUTE_NORMAL, GENERIC_READ, GENERIC_WRITE, HANDLE};
#[derive(Debug)]
pub struct PipeClient {
    is_server: bool,
    handle: Handle,
}

impl PipeClient {
    fn create_pipe(path: &Path) -> io::Result<HANDLE> {
        let mut os_str: OsString = path.as_os_str().into();
        os_str.push("\x00");
        let u16_slice = os_str.encode_wide().collect::<Vec<u16>>();

        unsafe { WaitNamedPipeW(u16_slice.as_ptr(), 0) };
        let handle: *mut winapi::ctypes::c_void = unsafe {
            CreateFileW(
                u16_slice.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                0,
                std::ptr::null_mut(),
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                std::ptr::null_mut(),
            )
        };

        if handle != INVALID_HANDLE_VALUE {
            Ok(handle)
        } else {
            Err(io::Error::last_os_error())
        }
    }

    pub fn connect<P: AsRef<Path>>(path: P) -> io::Result<PipeClient> {
        let handle = PipeClient::create_pipe(path.as_ref())?;

        Ok(PipeClient {
            handle: Handle { inner: handle },
            is_server: false,
        })
    }
}

impl Drop for PipeClient {
    fn drop(&mut self) {
        unsafe { FlushFileBuffers(self.handle.inner) };
        if self.is_server {
            unsafe { DisconnectNamedPipe(self.handle.inner) };
        }
    }
}

impl Read for PipeClient {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let mut bytes_read = 0;
        let ok = unsafe {
            ReadFile(
                self.handle.inner,
                buf.as_mut_ptr() as LPVOID,
                buf.len() as DWORD,
                &mut bytes_read,
                std::ptr::null_mut(),
            )
        };

        if ok != 0 {
            Ok(bytes_read as usize)
        } else {
            match io::Error::last_os_error().raw_os_error().map(|x| x as u32) {
                Some(winerror::ERROR_PIPE_NOT_CONNECTED) => Ok(0),
                Some(err) => Err(io::Error::from_raw_os_error(err as i32)),
                _ => panic!(""),
            }
        }
    }
}

impl Write for PipeClient {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let mut bytes_written = 0;
        let ok = unsafe {
            WriteFile(
                self.handle.inner,
                buf.as_ptr() as LPCVOID,
                buf.len() as DWORD,
                &mut bytes_written,
                std::ptr::null_mut(),
            )
        };

        if ok != 0 {
            Ok(bytes_written as usize)
        } else {
            Err(io::Error::last_os_error())
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        let ok = unsafe { FlushFileBuffers(self.handle.inner) };

        if ok != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
}

#[derive(Debug)]
pub struct PipeServer {
    path: Vec<u16>,
    next_pipe: Handle,
}

fn to_u16s<S: AsRef<OsStr>>(s: S) -> io::Result<Vec<u16>> {
    let mut maybe_result: Vec<u16> = s.as_ref().encode_wide().collect();
    if maybe_result.contains(&0) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "strings passed to WinAPI cannot contain NULs",
        ));
    }
    maybe_result.push(0);
    Ok(maybe_result)
}

impl PipeServer {
    fn create_pipe(path: &[u16], first: bool) -> io::Result<Handle> {
        let mut access_flags = PIPE_ACCESS_DUPLEX;
        if first {
            access_flags |= FILE_FLAG_FIRST_PIPE_INSTANCE;
        }
        let handle = unsafe {
            CreateNamedPipeW(
                path.as_ptr(),
                access_flags,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                PIPE_UNLIMITED_INSTANCES,
                65536,
                65536,
                50,
                std::ptr::null_mut(),
            )
        };

        if handle != INVALID_HANDLE_VALUE {
            Ok(Handle { inner: handle })
        } else {
            Err(io::Error::last_os_error())
        }
    }

    fn connect_pipe(handle: &Handle) -> io::Result<()> {
        let result = unsafe { ConnectNamedPipe(handle.inner, std::ptr::null_mut()) };

        if result != 0 {
            Ok(())
        } else {
            match io::Error::last_os_error().raw_os_error().map(|x| x as u32) {
                Some(winerror::ERROR_PIPE_CONNECTED) => Ok(()),
                Some(err) => Err(io::Error::from_raw_os_error(err as i32)),
                _ => panic!(""),
            }
        }
    }

    pub fn bind<P: AsRef<Path>>(path: P) -> io::Result<Self> {
        let path = to_u16s(path.as_ref().as_os_str())?;
        let next_pipe = PipeServer::create_pipe(&path, true)?;
        Ok(PipeServer { path, next_pipe })
    }

    pub fn accept(&mut self) -> io::Result<PipeClient> {
        let handle = std::mem::replace(
            &mut self.next_pipe,
            PipeServer::create_pipe(&self.path, false)?,
        );

        PipeServer::connect_pipe(&handle)?;

        Ok(PipeClient {
            handle,
            is_server: true,
        })
    }
}

pub enum SingleInstance {
    /// The command was delivered to the running instance.
    Forwarded,
    /// This process owns the pipe and must accept commands from later launches.
    Primary(PipeServer),
    /// Neither forwarding nor owning the pipe succeeded.
    Unavailable(io::Error),
}

/// Forwards `command` to the running instance or becomes the instance that receives commands.
/// Binding fails with `ERROR_ACCESS_DENIED` while another process still owns the pipe (starting,
/// exiting or busy with another launch), so the handoff is retried a bounded number of times.
pub fn acquire_single_instance(
    path: &Path,
    command: &[u8],
    attempts: u32,
    delay: Duration,
) -> SingleInstance {
    let mut attempt = 1;
    loop {
        if let Ok(mut stream) = PipeClient::connect(path) {
            match stream.write_all(command).and_then(|_| stream.flush()) {
                Ok(()) => return SingleInstance::Forwarded,
                Err(error) => {
                    eprintln!("Failed to forward command to existing MyStremio instance: {error}")
                }
            }
        }
        match PipeServer::bind(path) {
            Ok(server) => return SingleInstance::Primary(server),
            Err(error)
                if attempt < attempts
                    && error.raw_os_error() == Some(winerror::ERROR_ACCESS_DENIED as i32) => {}
            Err(error) => return SingleInstance::Unavailable(error),
        }
        attempt += 1;
        thread::sleep(delay);
    }
}

#[derive(Debug)]
struct Handle {
    inner: HANDLE,
}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.inner) };
    }
}

unsafe impl Sync for Handle {}
unsafe impl Send for Handle {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_instance_forwards_to_primary() {
        let path = Path::new("//./pipe/mystremio-test-single-primary");
        let mut listener = match acquire_single_instance(path, b"", 1, Duration::ZERO) {
            SingleInstance::Primary(listener) => listener,
            _ => panic!("Expected the first launch to become primary"),
        };
        let receiver = thread::spawn(move || {
            let mut buf = vec![];
            listener.accept().unwrap().read_to_end(&mut buf).ok();
            buf
        });
        assert!(matches!(
            acquire_single_instance(path, b"magnet:?x", 1, Duration::ZERO),
            SingleInstance::Forwarded
        ));
        assert_eq!(receiver.join().unwrap(), b"magnet:?x");
    }

    #[test]
    fn single_instance_retries_until_busy_owner_releases_pipe() {
        let path = Path::new("//./pipe/mystremio-test-single-released");
        let owner = PipeServer::bind(path).unwrap();
        let busy = PipeClient::connect(path).unwrap();
        let release = thread::spawn(move || {
            thread::sleep(Duration::from_millis(150));
            drop(busy);
            drop(owner);
        });
        assert!(matches!(
            acquire_single_instance(path, b"", 50, Duration::from_millis(20)),
            SingleInstance::Primary(_)
        ));
        release.join().unwrap();
    }

    #[test]
    fn duplex_communication() {
        let socket_path = Path::new("//./pipe/basicsock");
        println!("{:?}", socket_path);
        let msg1 = b"hello";
        let msg2 = b"world!";

        let mut listener = PipeServer::bind(socket_path).unwrap();
        let thread = thread::spawn(move || {
            let mut stream = listener.accept().unwrap();
            let mut buf = [0; 5];
            stream.read(&mut buf).unwrap();
            assert_eq!(&msg1[..], &buf[..]);
            stream.write_all(msg2).unwrap();
        });

        let mut stream = PipeClient::connect(socket_path).unwrap();

        stream.write_all(msg1).unwrap();
        let mut buf = vec![];
        stream.read_to_end(&mut buf).unwrap();
        assert_eq!(&msg2[..], &buf[..]);
        drop(stream);

        thread.join().unwrap();
    }
}
