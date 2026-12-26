"""Open the private guide editor on this computer. Requires Python 3.10+ and Git."""
import argparse
import json
import mimetypes
import re
import secrets
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from desk import Desk
from guide import check

APP = Path(__file__).parent
STATIC = {'/':'editor.html','/editor.js':'editor.js','/editor.css':'editor.css',
          '/assets/updates/instrument-regular.woff2':'../assets/updates/instrument-regular.woff2',
          '/assets/updates/instrument-medium.woff2':'../assets/updates/instrument-medium.woff2',
          '/favicon.svg':'../favicon.svg'}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; "
       "frame-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def send(self,status,body,kind='text/plain; charset=utf-8'):
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Content-Security-Policy',CSP)
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(body)

    def result(self,status,obj):
        return self.send(status,json.dumps(obj,ensure_ascii=False).encode(),'application/json; charset=utf-8')

    def do_GET(self):
        if self.headers.get('Host') != self.server.host:
            return self.send(403,b'Forbidden')
        name=urlsplit(self.path).path
        file=None
        if name in STATIC:
            file=APP/STATIC[name]
        elif self.server.desk.site and re.fullmatch(r'/assets/guide/images/[a-f0-9]{20}\.(?:jpg|webp|png)',name):
            file=self.server.desk.site/name[1:]
            if name[1:] in self.server.desk.images:
                data=self.server.desk.images[name[1:]]
                return self.send(200,data,mimetypes.guess_type(file)[0] or 'application/octet-stream')
        if file and file.is_file():
            kinds={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8',
                   '.css':'text/css; charset=utf-8','.woff2':'font/woff2'}
            return self.send(200,file.read_bytes(),kinds.get(file.suffix) or mimetypes.guess_type(file)[0] or 'application/octet-stream')
        self.send(404,b'Not found')

    def do_POST(self):
        s=self.server
        if (self.headers.get('Host')!=s.host or self.headers.get('Origin')!='http://'+s.host or
            self.headers.get_content_type()!='application/json' or
            not secrets.compare_digest(self.headers.get('X-Guide-Desk','').encode(),s.key.encode())):
            return self.send(403,b'Forbidden')
        try:
            size=int(self.headers.get('Content-Length','0'))
            check(0 < size <= 2_000_000, 'The draft is too large for a single request.')
            doc=json.loads(self.rfile.read(size))
            check(isinstance(doc,dict),'Invalid request.')
            s.touched=time.monotonic()
            with s.guard:
                desk=s.desk
                if self.path == '/api/sync':
                    answer=desk.sync()
                elif self.path == '/api/stop':
                    s.done=True
                    answer={'closed':True}
                elif self.path in ('/api/save','/api/discard','/api/review','/api/publish',
                                   '/api/review_links','/api/publish_links'):
                    answer=getattr(desk,self.path[5:])(doc)
                else:
                    return self.send(404,b'Not found')
            self.result(200,answer)
        except ValueError as error:
            self.result(400,{'error':str(error)})
        except Exception:
            self.result(500,{'error':'The operation could not be confirmed. Keep this tab open and check the local files and the public list before retrying.'})


def serve(desk,open_browser=True):
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        server.guard=threading.Lock()
        server.desk=desk
        server.key=secrets.token_urlsafe(32)
        server.host='127.0.0.1:'+str(server.server_port)
        server.touched=time.monotonic()
        server.done=False
        server.timeout=1
        url='http://'+server.host+'/#'+server.key
        if open_browser:
            check(webbrowser.open_new_tab(url),'Could not open the browser.')
        else:
            print(url,flush=True)
        while not server.done and time.monotonic()-server.touched < 4*3600:
            server.handle_request()


if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser(description=__doc__)
        parser.add_argument('--no-browser',action='store_true')
        serve(Desk(),not parser.parse_args().no_browser)
    except Exception as error:
        if sys.stderr is not None:
            raise
        import ctypes
        ctypes.windll.user32.MessageBoxW(0,str(error),'Labrynth · Guide updates',16)
        sys.exit(1)
