"""Private change-log desk. No listener or draft file on the public site."""
from __future__ import annotations

import contextlib
import datetime as dt
import hashlib
import io
import json
import os
import re
import secrets
import subprocess
import tarfile
import tempfile
import time
import unicodedata
from pathlib import Path

import edition

from guide import (ADDRESS, ART_FILE, ENTRY_FILE, KINDS, OUTPUT, SITE, check,
                   entry_url, outputs, public_index, read, render, validate)

REPO = 'https://github.com/kaiharimoto/labrynth.info.git'
PUBLIC = ('kind', 'title', 'body', 'effective', 'targets', 'cards', 'links')
BUILD = ('guide.py','navigation.css','navigation.js','updates.css','updates.js',*edition.TEMPLATE)


def user_folder():
    root = os.getenv('LOCALAPPDATA') or os.getenv('XDG_DATA_HOME') or (Path.home()/'.local/share')
    return Path(root)/'Labrynth'/'Guide updates'/'private'


def pretty(obj):
    return json.dumps(obj, indent=2, ensure_ascii=False) + '\n'


def digest(obj):
    return hashlib.sha256(json.dumps(obj, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.replace(f.name,path)
    finally:
        Path(f.name).unlink(missing_ok=True)


@contextlib.contextmanager
def writer_lock(folder):
    """A second window or an old tab must not silently overwrite another edit."""
    folder.mkdir(parents=True,exist_ok=True)
    with (folder/'writing.lock').open('a+b') as lock:
        lock.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise ValueError('Another window is saving. Try again in a moment.') from None
        yield


def slug(title):
    text = unicodedata.normalize('NFKD',title.lower()).encode('ascii','ignore').decode()
    return '-'.join(re.findall('[a-z0-9]+',text))[:62].rstrip('-') or 'guide-update'


class Publication:
    """Separate object store and temporary index. Never touch a working checkout.

    Only read a published snapshot. Only stage reviewed outputs. Publishing uses
    an ordinary fast-forward push, never a force push. The expected parent is
    checked again before making the commit.
    """
    def __init__(self, folder, repo=REPO):
        self.repo = repo
        self.folder = folder
        self.cache = folder/'site.git'
        self.cache.parent.mkdir(parents=True, exist_ok=True)
        if not (self.cache/'HEAD').exists():
            self.git('init','--bare','--initial-branch=main',str(self.cache),init=True)
        if self.repo == REPO:
            # Machine-local identity for this one publication store. A public
            # update must never expose the Windows account's email address.
            self.git('config','--local','user.name','kaiharimoto')
            self.git('config','--local','user.email','196390664+kaiharimoto@users.noreply.github.com')

    def git(self,*args,data=None,init=False,index=None):
        base = ['git'] if init else ['git','--git-dir='+str(self.cache)]
        env = {k:v for k,v in os.environ.items() if k not in
               ('GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_COMMON_DIR',
                'GIT_AUTHOR_NAME','GIT_AUTHOR_EMAIL','GIT_COMMITTER_NAME','GIT_COMMITTER_EMAIL')}
        env.update({'GIT_TERMINAL_PROMPT':'0', 'GCM_INTERACTIVE':'never', 'LC_ALL':'C'})
        if index:
            env['GIT_INDEX_FILE'] = str(index)
        try:
            proc = subprocess.run(base+list(args),cwd=self.folder,input=data,capture_output=True,timeout=90,
                                  creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),env=env)
        except (OSError,subprocess.TimeoutExpired):
            raise ValueError('Git was unavailable or the connection timed out. The private draft stays here.') from None
        if proc.returncode:
            if args[0]=='push':
                raise ValueError('GitHub did not confirm the update. Refresh and check the public list before trying again.')
            if args[0]=='fetch':
                raise ValueError('Could not check the live branch. The last local copy is still available.')
            raise ValueError('Could not prepare the site ('+args[0]+'). Check the local Git setup.')
        return proc.stdout

    def fetch(self):
        self.git('fetch','--quiet','--no-tags','--depth=1',self.repo,'refs/heads/main')
        head = self.git('rev-parse','FETCH_HEAD').decode().strip()
        check(re.fullmatch(r'[a-f0-9]{40,64}',head), 'Could not identify the published commit.')
        return head

    def extract(self, head, directory, previous=None):
        """Never import, execute or reuse scripts fetched from the publishing branch."""
        needed = ['index.html', ENTRY_FILE, ART_FILE, 'updates/index.html', 'updates/feed.xml',
                  'assets/guide/images','assets/updates','favicon.svg']
        src = self.git('archive','--format=tar',head,'--',*needed,*['_guide/'+f for f in BUILD])
        verified = set()
        with tarfile.open(fileobj=io.BytesIO(src),mode='r:') as archive:
            for member in archive:
                if not member.isfile():
                    continue
                path = member.name
                if path in ('_guide/'+f for f in BUILD):
                    data = archive.extractfile(member).read()
                    check(data.replace(b'\r\n',b'\n') == (SITE/path).read_bytes().replace(b'\r\n',b'\n'),
                          'A newer site template is available. Update the editing desk before publishing.')
                    verified.add(path)
                elif path in needed or re.fullmatch(r'assets/(guide/images/[a-f0-9]{20}\.(?:jpg|webp|png)|updates/instrument-(?:regular|medium)\.woff2)',path):
                    dest = directory/path
                    dest.parent.mkdir(parents=True,exist_ok=True)
                    payload = archive.extractfile(member).read()
                    if previous and path.startswith('assets/') and (previous/path).is_file() and (previous/path).read_bytes()==payload:
                        try:
                            os.link(previous/path,dest)
                            continue
                        except OSError:
                            pass
                    dest.write_bytes(payload)
        check(len(verified)==len(BUILD),'Check the installed publishing tools.')
        for name in BUILD:
            (directory/'_guide'/name).write_bytes((SITE/'_guide'/name).read_bytes().replace(b'\r\n', b'\n'))

    def push(self, head, content, key, *, edition_images=None):
        check(set(content)==set(OUTPUT) | {ENTRY_FILE},'Unexpected publication files.')
        payloads={path:text.encode('utf-8') for path,text in content.items()}
        for path,bits in (edition_images or {}).items():
            edition.check_file(path,bits)
            payloads[path]=bits
        check(self.fetch()==head, 'The site changed. Refresh and review this draft against the new guide.')
        with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
            index = Path(tmp)/'index'
            self.git('read-tree',head,index=index)
            for path, bits in payloads.items():
                blob = self.git('hash-object','-w','--stdin',data=bits).decode().strip()
                self.git('update-index','--add','--cacheinfo','100644,'+blob+','+path,index=index)
            tree = self.git('write-tree',index=index).decode().strip()
            commit = self.git('commit-tree',tree,'-p',head,'-m','Update the guide log: '+key).decode().strip()
        changed = set(self.git('diff','--name-only',head,commit).decode().splitlines())
        check(changed and changed <= set(payloads) and (ENTRY_FILE in changed or edition_images is not None),
              'No public changes to send.')
        self.git('push','--quiet',self.repo,commit+':refs/heads/main')
        return commit


class Desk:
    def __init__(self, folder=None, repo=REPO):
        self.folder = Path(folder or user_folder()).resolve()
        check(not self.folder.is_relative_to(SITE), 'Drafts need a location outside the website.')
        self.folder.mkdir(parents=True,exist_ok=True)
        self.drafts = self.folder/'drafts'
        self.drafts.mkdir(exist_ok=True)
        self.public = Publication(self.folder,repo)
        self.pending = {}
        self.head = None
        self.last_problem = ''
        self.current = self.folder/'latest'
        self.site = None
        if self.current.exists():
            old = read(self.current).strip()
            if re.fullmatch('[0-9a-f]{40,64}',old) and (self.folder/old).is_dir():
                self.load(old)

    def load(self,head):
        site = self.folder/head
        entries = json.loads(read(site/ENTRY_FILE))
        source=read(site/'index.html')
        page,images=edition.package(source,lambda path:self.public.git('show',head+':'+path))
        new_images={}
        for name,bits in images.items():
            if (site/name).exists():
                check((site/name).read_bytes()==bits, 'A stored image changed. Check '+name)
            else:
                new_images[name]=bits
        targets,faces = public_index(site,page)
        # A re-export can retire several chapter IDs at once. The desk must
        # still open. Accept those old IDs only while reading the snapshot,
        # never when rendering, reviewing or publishing an entry.
        retired = {key for item in entries for key in item.get('targets',[])
                   if isinstance(key,str) and key not in targets and re.fullmatch(r'd-[\w./-]+',key)}
        validate(entries,targets.keys() | retired,faces)
        refresh=source!=page
        if not retired and not refresh:
            generated=outputs(site,entries,page=page)
            refresh=any(text!=read(site/path) for path,text in generated.items())
        self.head,self.site,self.entries,self.targets,self.faces = head,site,entries,targets,faces
        self.web_page,self.images,self.refresh,self.raw=page,new_images,refresh,source!=page
        self.pending.clear()

    def sync(self):
        with writer_lock(self.folder):
            try:
                head = self.public.fetch()
                if not (self.folder/head).exists():
                    with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
                        snap = Path(tmp)/'site'
                        snap.mkdir()
                        self.public.extract(head,snap,self.site)
                        # A removed section may need retargeting in this editor.
                        # Show it as missing here. Verify all links at review.
                        public_index(snap,read(snap/'index.html'))
                        snap.replace(self.folder/head)
                self.load(head)
                atomic(self.current,head.encode())
                self.last_problem = ''
            except ValueError as exc:
                self.last_problem = str(exc)
                if not self.head:
                    raise
        return self.state()

    def path(self, key):
        check(isinstance(key,str) and re.fullmatch('[a-f0-9]{24}',key),'Choose a saved draft.')
        return self.drafts/(key+'.json')

    def latest(self, doc):
        path = self.path(doc.get('key'))
        check(path.exists(), 'Draft no longer found. Refresh before editing.')
        actual = json.loads(read(path))
        check(actual['revision']==doc.get('revision'), 'This draft changed in another tab. Copy your wording before refreshing.')
        return actual

    def state(self):
        check(self.head,'No guide loaded. Refresh when online.')
        drafts = sorted((json.loads(read(p)) for p in self.drafts.glob('*.json')),key=lambda x:x['saved'],reverse=True)
        missing=[e['id'] for e in self.entries if any(t not in self.targets for t in e['targets'])]
        return {'head':self.head, 'problem': self.last_problem, 'missing':missing, 'entries':self.entries,'targets':self.targets,
                'refresh':self.refresh,'raw':self.raw,'pictures':len(self.images),
                'cards':self.faces,'kinds':KINDS, 'today':dt.date.today().isoformat(), 'drafts':drafts}

    def save(self, doc):
        """Incomplete drafts are fine. No preview or commit runs until explicitly requested."""
        with writer_lock(self.folder):
            if doc.get('key'):
                old = self.latest(doc)
                key,source,base = old['key'],old['source'],old['base']
            else:
                key = secrets.token_hex(12)
                source = doc.get('source') or ''
                found = next((e for e in self.entries if e['id']==source),None)
                check(not source or found and self.head==doc.get('head'),'Refresh before revising an existing update.')
                base = digest(found) if source else ''
            data = doc.get('fields',{})
            check(isinstance(data,dict) and not set(data)-set(PUBLIC),'Unknown draft fields.')
            for name in ('title','kind','body','effective'):
                check(isinstance(data.get(name,''),str),'Invalid text.')
            for name in ('targets','cards'):
                check(isinstance(data.get(name,[]),list) and all(isinstance(v,str) for v in data.get(name,[])),'Invalid selection.')
            check(isinstance(data.get('links',[]),list) and
                  all(isinstance(l,dict) and set(l)=={'text','url'} and all(isinstance(v,str) for v in l.values()) for l in data.get('links',[])),
                  'Invalid draft link.')
            note = doc.get('private','')
            check(isinstance(note,str),'Invalid note.')
            saved = dict(key=key,source=source,base=base,revision=secrets.token_hex(16),
                         saved=int(time.time()*1000),fields=data,private=note)
            atomic(self.path(key),pretty(saved).encode())
            self.pending.pop(key,None)
            return saved

    def discard(self, doc):
        with writer_lock(self.folder):
            key = self.latest(doc)['key']
            self.path(key).unlink()
            self.pending.pop(key,None)
        return {'done':True}

    def prepare(self, doc):
        check(self.head and not self.last_problem,'Refresh before publishing. Your draft is saved privately.')
        check(not self.refresh, 'Review the new guide export first. Your draft stays private.')
        data = doc['fields']
        # Strict allowlist: never serialize a draft into any public file.
        entry = {field:data[field] for field in PUBLIC if data.get(field)}
        for field in ('title','body','effective'):
            if field in entry:
                entry[field] = entry[field].strip()
        items = self.entries.copy()
        if doc['source']:
            position = next((i for i,e in enumerate(items) if e['id']==doc['source']),None)
            check(position is not None and digest(items[position])==doc['base'],
                  'The published update changed. Start a new revision so the other edit is kept.')
            original = items[position]
            entry.update(id=original['id'],date=original['date'])
            check(entry!=original,'No wording, links or cards have changed.')
            items[position]=entry
        else:
            key = slug(entry.get('title',''))
            ids = {e['id'] for e in items}
            if key in ids:
                key += '-' + doc['key'][:8]
            entry.update(id=key,date=dt.date.today().isoformat())
            check(not any(e['title']==entry.get('title') and e['body']==entry.get('body') for e in items),
                  'This update is already published.')
            items.insert(0,entry)
        validate(items,self.targets,self.faces)
        content = outputs(self.site,items)
        content[ENTRY_FILE]=pretty(items)
        return entry,content

    def prepare_links(self, changes):
        """Only move retired destinations. All public copy, dates and permalinks stay put."""
        check(self.head and not self.last_problem, 'Refresh the guide before repairing links.')
        old = {t for e in self.entries for t in e['targets'] if t not in self.targets}
        check((old or self.refresh) and isinstance(changes,dict) and set(changes)==old
              and all(isinstance(v,str) and v in self.targets for v in changes.values()),
              'Choose a current passage for each retired link.')
        items, repaired = [], []
        for entry in self.entries:
            if old.intersection(entry['targets']):
                links=list(dict.fromkeys(changes.get(x,x) for x in entry['targets']))
                entry={**entry, 'targets':links}
                repaired.append(entry)
            items.append(entry)
        content=outputs(self.site,items,page=self.web_page,images=self.images)
        content[ENTRY_FILE]=pretty(items) if repaired else read(self.site/ENTRY_FILE)
        return repaired or items,content

    def review_links(self, doc):
        check(self.head==doc.get('head'), 'The guide changed. Refresh before replacing links.')
        changes=doc.get('changes')
        repaired,content=self.prepare_links(changes)
        token=secrets.token_hex(20)
        self.pending['links']=(token,self.head,dict(changes),digest(content),time.monotonic())
        return {'review':token, 'count':len(repaired),
                'html':render(self.site,repaired,self.targets,self.faces,specimen=True)}

    def publish_links(self, doc):
        with writer_lock(self.folder):
            proof=self.pending.pop('links',None)
            check(proof and proof[:2]==(doc.get('review'),self.head) and time.monotonic()-proof[4]<900,
                  'Review the updated links before publishing.')
            repaired,content=self.prepare_links(proof[2])
            check(digest(content)==proof[3], 'The preview changed. Review the updated links again.')
            commit=self.public.push(self.head,content,'refresh published guide links',edition_images=self.images)
            self.last_problem='The links were sent. Refresh before publishing again.'
            return {'url':ADDRESS if self.refresh else entry_url(repaired[0]),'commit':commit}

    def review(self, doc):
        saved = self.latest(doc)
        entry,content = self.prepare(saved)
        token = secrets.token_hex(20)
        self.pending[saved['key']] = (token,saved['revision'],self.head,digest(content),time.monotonic())
        return {'review':token,'url':entry_url(entry),'date':entry['date'],
                'html':render(self.site,[entry],self.targets,self.faces,specimen=True)}

    def publish(self, doc):
        with writer_lock(self.folder):
            saved = self.latest(doc)
            proof = self.pending.pop(saved['key'], None)
            check(proof and proof[:3]==(doc.get('review'),saved['revision'],self.head)
                  and time.monotonic()-proof[4] < 900, 'Review the latest saved version before publishing.')
            entry,content = self.prepare(saved)
            check(digest(content)==proof[3], 'The preview changed. Review the update again.')
            commit = self.public.push(self.head,content,entry['id'])
            # After a confirmed push, do not invite another publish if refresh fails.
            self.last_problem = 'The update was sent. Refresh before publishing again.'
            result = {'url':entry_url(entry), 'commit':commit}
            done = self.folder/'published'
            done.mkdir(exist_ok=True)
            self.path(saved['key']).replace(done/(saved['key']+'.json'))
            return result
