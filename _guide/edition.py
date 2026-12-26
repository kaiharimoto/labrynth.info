"""Restore the approved web presentation after a single-file export from Neue.

Work on the already public export. Never read the author's private guide or evaluate
an export. Existing custom metadata and unrecognised artwork require manual review.
"""
from __future__ import annotations

import base64
import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ORIGIN = 'https://labrynth.info/'
COVERS = {
    'assets/social/labrynth-masterclass-og-554f5b66d9e1.png': '554f5b66d9e1c9fca5216144979d77ef191f8f401d67c5e426448a05b23d71cc',
    'assets/social/labrynth-masterclass-x-1b7668e5972f.png': '1b7668e5972f7a3acada8e7cc67a3556a8a45320bbee0e04aea1b7f189708898',
}
ART = 'assets/guide/lovely-7b4c382981de5381.js'
ART_HASH = '7b4c382981de538180fadb5ea7573e57f9edc890270e115c0cc4bf1c34b211a6'
START = '(function openArtwork(data) {'
TEMPLATE = ('edition.py','social.txt','artwork.txt')
IMAGE = re.compile(r'((?:<image id="p\d+" href=|<img [^>]*?src=)")data:image/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)"')
WEB = re.compile(r'"(/assets/guide/images/[a-f0-9]{20}\.(?:jpg|webp|png))"')


def sha(value):
    return hashlib.sha256(value).hexdigest()


def require(condition, reason):
    if not condition:
        raise ValueError('The new export needs review. '+reason)


def check_file(name, data):
    is_image=re.fullmatch(r'assets/guide/images/([0-9a-f]{20})\.(jpg|png|webp)',name)
    signature=(data.startswith(b'\xff\xd8\xff') if name.endswith('.jpg') else
               data.startswith(b'\x89PNG\r\n\x1a\n') if name.endswith('.png') else
               data.startswith(b'RIFF') and data[8:12]==b'WEBP')
    require(is_image and signature and sha(data).startswith(is_image[1]), 'Check the card image and its fingerprint.')


def single_file(page):
    return START in page and '<meta name="neue-site"' in page


def package(page,asset):
    """Return a web-ready page plus image bytes. Refuse any non-reversible change."""
    if not single_file(page):
        return page,{}
    require(all(marker in page for marker in ('<title>Raise Moon Labrynth ·', 'id="guide-component"',
            'https://play.labrynth.info', 'content="'+ORIGIN+'"')), 'Use the public Raise Moon guide.')
    require('name="twitter:image"' not in page and 'rel="canonical"' not in page and
            '<meta name="description"' not in page, 'A custom social preview is already present.')
    nl='\r\n' if '\r\n' in page else '\n'

    def template(name):
        return (HERE/name).read_text(encoding='utf-8').rstrip().replace('\n',nl)

    def once(text,old,new):
        require(text.count(old)==1,'Check the marker '+old[:36]+'.')
        return text.replace(old,new,1)

    for name,expected in {**COVERS,ART:ART_HASH}.items():
        require(sha(asset(name))==expected, 'Check the approved '+name+'.')
    title=page.find('<meta property="og:type"')
    stop=page.find('<meta http-equiv="Content-Security-Policy"')
    require(0<title<stop<10000,'Check the initial metadata.')
    head=page[title:stop]
    require(not re.sub(r'<meta (?:property|name)="(?:twitter:|og:)[^"]+" content="[^"]*">','',head).strip(),
            'Unexpected content among the social tags.')
    start,end=page.index(START),page.rfind('</script>')
    runtime=page[start:end]
    require(end>start and sha(runtime.encode())==ART_HASH,'The cover animation changed. Check it before replacing the published version.')
    images={}
    def move(match):
        prefix,mime,raw=match.groups()
        bits=base64.b64decode(raw,validate=True)
        require(base64.b64encode(bits).decode()==raw,'Unexpected image encoding.')
        ext='jpg' if mime=='jpeg' else mime
        path='assets/guide/images/'+sha(bits)[:20]+'.'+ext
        check_file(path,bits)
        require(images.setdefault(path,bits)==bits,'Two images share a destination.')
        return prefix+'/'+path+'"'

    def restore(match):
        path=match[1][1:]
        require(path in images,'Mixed inline and web images.')
        mime=path.rsplit('.',1)[1]
        mime='jpeg' if mime=='jpg' else mime
        return '"data:image/'+mime+';base64,'+base64.b64encode(images[path]).decode()+'"'

    media='img-src data: blob:;'
    script="script-src 'unsafe-inline' data: blob:;"
    access=media[:-1]+' '+' '.join(ORIGIN+p for p in ('assets/guide/images/','assets/social/','favicon.svg','favicon.ico','apple-touch-icon.png'))+';'
    launch=script[:-1]+' '+ORIGIN+ART+';'
    patches=((head,nl+template('social.txt')+nl),('</title>','</title>'+nl+template('artwork.txt')),
             (media,access),(script,launch))
    web=page[:start]+page[end:]
    for old,new in patches:
        web=once(web,old,new)
    web=IMAGE.sub(move,web)
    require(len(images)>5 and not re.search(r'data:image/\w+;base64,[a-zA-Z0-9+/=]{20480}',web),
            'Unexpected or incomplete guide images.')
    undo=WEB.sub(restore,web)
    for old,new in reversed(patches):
        undo=once(undo,new,old)
    i=undo.rfind('</script>')
    require(undo[:i]+runtime+undo[i:]==page, 'The complete source could not be recovered.')
    return web,images
