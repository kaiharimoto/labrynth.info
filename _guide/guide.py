"""Build the public change log from reviewed entries and the *published* guide.

    python _guide/guide.py --check
    python _guide/guide.py --build

All paths are relative to this file. Nothing here reads a private book, draft or token.
"""
from __future__ import annotations

import argparse
import base64
import collections
import datetime as dt
import email.utils
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from html import escape, unescape
from pathlib import Path
from urllib.parse import quote, urlsplit

import edition as web_edition

SITE = Path(__file__).resolve().parent.parent
ORIGIN = 'https://labrynth.info'
ADDRESS = ORIGIN + '/updates/'
ATOM = 'http://www.w3.org/2005/Atom'
KINDS = {
    'deck': 'Deck list', 'cards': 'New cards', 'decks': 'New decks', 'matchups': 'Matchups',
    'format': 'Format', 'banlist': 'Ban list', 'rulings': 'Rulings',
    'strategy': 'Strategy', 'correction': 'Correction', 'guide': 'Guide', 'video': 'Video'
}
ENTRY_FILE = '_guide/entries.json'
ART_FILE = '_guide/card-faces.json'
OUTPUT = ('index.html', 'updates/index.html', 'updates/feed.xml', ART_FILE)
START_ID = 'd-start-here/finding-a-passage/bookmark'
START_LINK = '<div class="cg-links"><a href="' + ADDRESS + '" target="_blank" rel="noopener noreferrer">Guide updates<span aria-hidden="true"> →</span></a></div>'
MARKS = ('/* Guide updates · begin */', '/* Guide updates · end */')


def read(p: Path) -> str:
    # The guide contains pre-existing CRLF and LF parts. Never resave unrelated bytes.
    return p.read_bytes().decode('utf-8')


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def clean_text(value):
    return ' '.join(unescape(re.sub('<[^>]*>', '', value)).split())


def catalogue(page, site=SITE):
    """Only expose navigable chapters, sections and public card faces to the editor."""
    targets = {}
    number = 0
    for tag, key, text in re.findall(r'<(h2|h3) id="(d-[^"]+)">(.*?)</\1>', page, re.S):
        key = unescape(key)
        if tag == 'h2':
            number += 1
        check(key not in targets, 'Duplicate guide heading: ' + key)
        targets[key] = {'number': str(number).zfill(2), 'name': clean_text(text), 'chapter': tag == 'h2'}
    check(targets and 'd-start-here' in targets and 'd-the-deck-on-one-page' in targets,
          'This is not the Raise Moon guide. Check the new export.')
    pictures = dict(re.findall(r'<image id="(p\d+)" href="(/assets/guide/images/[a-f0-9]{20}\.(?:jpg|webp|png))"', page))
    # Neue also writes a single-file version. Match its embedded images to
    # existing public files by content, never by a mutable position in the list.
    for picture, mime, raw in re.findall(r'<image id="(p\d+)" href="data:image/(jpeg|png|webp);base64,([a-zA-Z0-9+/=]+)"', page):
        fingerprint = hashlib.sha256(base64.b64decode(raw,validate=True)).hexdigest()[:20]
        name = 'assets/guide/images/' + fingerprint + ('.jpg' if mime=='jpeg' else '.'+mime)
        if (site/name).is_file():
            pictures[picture] = '/'+name
    raw = re.search(r'<script[^>]* id="cg-catalog">([^<]*)</script>', page)
    cards = {}
    if raw:
        for card in json.loads(raw[1]):
            src = pictures.get(card.get('picture'))
            if src:
                cards[str(card['id'])] = {'name': card['name'], 'src': src}
    return targets, cards


def public_index(site, page):
    # A card that leaves the Main or Side Deck can also leave its card index.
    # Remember the public image in use before that happens.
    targets, cards = catalogue(page,site)
    if (site/ART_FILE).is_file():
        old = json.loads(read(site/ART_FILE))
        for key, face in old.items():
            check(re.fullmatch(r'[0-9]+', key) and set(face) == {'name', 'src'} and
                  re.fullmatch(r'/assets/guide/images/[a-f0-9]{20}\.(jpg|webp|png)', face['src']),
                  'Invalid saved card image.')
            words(face['name'], 'a name for each saved card')
        cards.update(old)
    return targets, cards


def words(value, field, *, required=True):
    check(isinstance(value, str) and (value.strip() or not required), 'Enter ' + field + '.')
    check(not re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', value), 'Remove the control character in ' + field + '.')
    return value


def calendar_day(value):
    try:
        check(re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(value)), 'Use dates in YYYY-MM-DD form.')
        return dt.date.fromisoformat(value)
    except (ValueError, TypeError):
        raise ValueError('Enter a valid calendar date.') from None


def date_text(s):
    day = calendar_day(s)
    months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
    return f'{day.day} {months[day.month - 1]} {day.year}'


def validate(items, targets, faces, today=None):
    check(isinstance(items, list) and items, 'At least one published entry is needed.')
    ids = set()
    last = today or dt.date.today()
    for item in items:
        check(isinstance(item, dict), 'Each entry must be an object.')
        check(not set(item) - {'id','date','kind','title','body','effective','cards','targets','links'},
              'Only reviewed, public fields may appear in the change log.')
        key = item.get('id')
        check(isinstance(key, str) and re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', key) and key not in ids,
              'Each update needs a unique, permanent lowercase link.')
        ids.add(key)
        day = calendar_day(item.get('date'))
        check(day <= last, 'Keep entries newest first. Future changes belong in drafts. Use Effective for a future date.')
        last = day
        if item.get('effective'):
            calendar_day(item['effective'])
        check(isinstance(item.get('kind'), str) and item['kind'] in KINDS, 'Choose a topic.')
        words(item.get('title'), 'a headline')
        words(item.get('body'), 'what changed and why it matters')
        check(isinstance(item.get('targets'), list) and item['targets'], 'Select an affected chapter or section.')
        for field, catalog, label in [('targets', targets, 'section'), ('cards', faces, 'card')]:
            values = item.get(field, [])
            check(isinstance(values, list) and all(isinstance(v, str) for v in values),
                  'Invalid list of ' + field + '.')
            check(len(set(values)) == len(values), f'Remove the duplicate {label} in {key}.')
            for value in values:
                check(value in catalog, f'Missing {label} in {key}: {value}. Retarget it before publishing.')
        check(len(item.get('cards', [])) <= 3, 'Pick at most three cards for the illustration.')
        check(isinstance(item.get('links', []), list), 'Invalid links.')
        for link in item.get('links', []):
            check(isinstance(link, dict) and set(link) == {'text','url'}, 'Each external link needs a name and address.')
            words(link['text'], 'the link label')
            url = words(link['url'], 'the link address')
            parsed = urlsplit(url)
            check(url.startswith('https://') and parsed.hostname and '.' in parsed.hostname and
                  not parsed.username and not parsed.password and not re.search(r'[\s\\<>"]', url),
                  'Use a complete HTTPS link without spaces or login details.')
            _ = parsed.port


def entry_url(item):
    return ADDRESS + '#update-' + item['id']


def dest(key):
    return '/#' + quote(key, safe='/-._')


def edition(item):
    return item['date'] + '/' + item['id']


def chapter_links(item, targets):
    for target in item['targets']:
        at = targets[target]
        yield dest(target), at['number'], at['name']


def article(item, targets, faces, *, specimen=False):
    key = item['id']
    when = item['date']
    label = KINDS[item['kind']]
    effective = item.get('effective')
    effective_text = (f'<span>Effective <time datetime="{effective}">{date_text(effective)}</time></span>'
                      if effective else '')
    pictures = []
    for cid in item.get('cards', []):
        face = faces[cid]
        pictures.append(f'<img src="{escape(face["src"])}" width="82" height="120" alt="{escape(face["name"])}">')
    images = '<div class="cards">' + ''.join(pictures) + '</div>' if pictures else ''
    body = ''.join('<p>' + escape(p).replace('\n', '<br>') + '</p>' for p in item['body'].strip().split('\n\n') if p.strip())
    links = ''.join(f'<a href="{escape(link["url"])}" target="_blank" rel="noopener noreferrer">{escape(link["text"])}<span aria-hidden="true"> ↗</span></a>' for link in item.get('links', []))
    chapters = ''.join(f'<a href="{url}"><span class="number">{n}</span><span>{escape(title)}</span><span aria-hidden="true">→</span></a>'
                       for url, n, title in chapter_links(item, targets))
    title = escape(item['title'])
    anchor = '' if specimen else f'''<a class="copy" href="#update-{key}" aria-label="Copy link to {title}" title="Copy link">
<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round">
<path d="M10 13.8a4.3 4.3 0 0 0 6.1 0l4-4a4.3 4.3 0 1 0-6.1-6.1l-2.4 2.4M14 10.2a4.3 4.3 0 0 0-6.1 0l-4 4A4.3 4.3 0 0 0 10 20.3l2.4-2.4"/></svg></a>'''
    return f'''<article id="update-{key}" data-kind="{item['kind']}" data-edition="{edition(item)}" aria-labelledby="title-{key}">
<div class="stamp"><time datetime="{when}">{date_text(when)}</time><span>{label}</span>{effective_text}{anchor}</div>
<div class="story">
<div class="prose"><h2 id="title-{key}">{title}</h2>{body}</div>
{images}
</div>
{'<div class="sources">'+links+'</div>' if links else ''}
<div class="jumps">{chapters}</div>
</article>'''


def render(site, items, targets, faces, *, specimen=False):
    counts = collections.Counter(item['kind'] for item in items)
    kinds = [('all', 'All updates', len(items))] + [(k, name, counts[k]) for k, name in KINDS.items() if counts[k]]
    filters = ''.join(f'<button type="button" aria-pressed="{str(key=="all").lower()}" data-filter="{key}"><span>{name}</span><span>{count:02}</span></button>'
                      for key, name, count in kinds)
    options = ''.join(f'<option value="{key}">{name} ({count})</option>' for key, name, count in kinds)
    content = '\n'.join(article(item, targets, faces, specimen=specimen) for item in items)
    title = 'Guide updates · Raise Moon Labrynth'
    description = 'Changes to kai’s Raise Moon Labrynth guide, with links to the plays, matchups and card choices behind each update.'
    meta = '' if specimen else f'''<link rel="canonical" href="{ADDRESS}">
<link rel="alternate" type="application/rss+xml" href="/updates/feed.xml" title="Raise Moon Labrynth updates">
<meta property="og:type" content="website">
<meta property="og:url" content="{ADDRESS}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{description}">
<meta property="og:image" content="{ORIGIN}/assets/social/labrynth-masterclass-og-554f5b66d9e1.png">
<meta property="og:image:alt" content="Raise Moon Labrynth Masterclass by kai">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{ORIGIN}/assets/social/labrynth-masterclass-x-1b7668e5972f.png">'''
    css = read(site/'_guide/updates.css')
    js = '' if specimen else '<script>\n'+read(site/'_guide/updates.js')+'\n</script>'
    page = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>{title}</title>
<meta name="description" content="{description}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
{meta}
<style>
{css}
</style>
</head>
<body{' class="specimen"' if specimen else ''}>
<header class="bar wrap"><a href="/" id="back"><span aria-hidden="true">←</span> Player’s guide</a><span>Raise Moon Labrynth</span></header>
<main class="wrap"{' inert' if specimen else ''}>
<header class="index">
<h1>Guide updates</h1>
<div class="tools" hidden>
<div class="groups" role="group" aria-label="Filter by topic">{filters}</div>
<div class="compact"><select aria-label="Filter by topic">{options}</select></div>
<label class="search"><svg width="16" height="16" viewBox="0 0 18 18" stroke="currentColor" stroke-width="1.5" fill="none" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5.5"/><path d="m11.5 11.5 5 5"/></svg><input type="search" placeholder="Find an update" aria-label="Find an update"></label>
</div>
</header>
<div class="entries">
{content}
<p id="empty" hidden>No matching updates. <button type="button" id="clear">Clear filters</button></p>
<div id="announce" class="sr" role="status"></div>
</div>
</main>
<footer class="wrap"><a href="/">Raise Moon Labrynth</a><a href="/updates/feed.xml">RSS feed</a></footer>
{js}
</body>
</html>
'''
    return page


def feed(items, targets):
    ET.register_namespace('atom', ATOM)
    root = ET.Element('rss', version='2.0')
    chan = ET.SubElement(root,'channel')
    def put(parent, tag, text):
        ET.SubElement(parent,tag).text = text
    put(chan, 'title', 'Raise Moon Labrynth · Guide updates')
    put(chan, 'link', ADDRESS)
    put(chan, 'description', 'Significant updates to kai’s Raise Moon Labrynth guide.')
    put(chan, 'language', 'en')
    ET.SubElement(chan, '{'+ATOM+'}link', href=ADDRESS+'feed.xml', rel='self', type='application/rss+xml')
    for item in items:
        row = ET.SubElement(chan,'item')
        put(row, 'title', item['title'])
        put(row, 'guid', entry_url(item))
        put(row, 'link', entry_url(item))
        put(row, 'category', KINDS[item['kind']])
        day = dt.datetime.combine(calendar_day(item['date']), dt.time(8), dt.timezone.utc)
        put(row, 'pubDate', email.utils.format_datetime(day, usegmt=True))
        body = '<p>' + escape(item['body']).replace('\n','<br>') + '</p>'
        if item.get('effective'):
            body += '<p>Effective ' + date_text(item['effective']) + '</p>'
        for link in item.get('links', []):
            body += f'<p><a href="{escape(link["url"])}">{escape(link["text"])}</a></p>'
        for url, number, label in chapter_links(item,targets):
            body += f'<p><a href="{ORIGIN}{url}">{number} {escape(label)}</a></p>'
        put(row, 'description', body)
    ET.indent(root)
    return ET.tostring(root, encoding='utf-8', xml_declaration=True).decode() + '\n'


def once(s, before, after):
    check(s.count(before) == 1, 'Expected one guide marker: ' + before[:64])
    return s.replace(before,after,1)


def install(site, page, latest):
    """Attach the same navigation to a freshly packaged guide or an existing edition."""
    check('content="https://labrynth.info/"' in page and 'name="neue-site"' in page and
          'id="guide-component"' in page and '<title>Raise Moon Labrynth ·' in page,
          'Use the public Raise Moon Labrynth export from Neue.')
    if not re.search(r'<a href="https://labrynth\.info/updates/"[^>]*>Guide updates', page):
        start = page.index(f'id="{START_ID}"')
        stop = page.index('</div>',start)
        check(page[stop-4:stop] == '</p>', 'Check the Start here paragraph before adding its link.')
        page = page[:stop] + START_LINK + page[stop:]
    marker = '<meta name="guide-edition" content="' + edition(latest) + '">'
    if '<meta name="guide-edition"' in page:
        prev = re.findall(r'<meta name="guide-edition" content="[^"]+">', page)
        check(len(prev)==1, 'Check the edition marker.')
        page = once(page, prev[0], marker)
    else:
        page = once(page, '</title>', '</title>\n'+marker+'\n<link rel="alternate" type="application/rss+xml" href="/updates/feed.xml" title="Raise Moon Labrynth updates">')
    for ext in ('css','js'):
        code = read(site/('_guide/navigation.'+ext)).strip()
        section = ('<style>', '</style>') if ext == 'css' else ('const contentsDialog = document.getElementById("contents")', '</script>')
        start = page.find(section[0])
        stop = page.find(section[1],start)
        check(0 <= start < stop, 'Cannot find the '+ext+' section.')
        part = page[start:stop]
        if MARKS[0] in part:
            check(part.count(MARKS[0])==part.count(MARKS[1])==1,'Unexpected update tools in the guide.')
            part = part[:part.index(MARKS[0])] + code + part[part.index(MARKS[1])+len(MARKS[1]):]
        elif ext == 'css':
            part += code + '\n'
        else:
            anchor = '(function installNavigation() {'
            part = once(part,anchor,code+'\n'+anchor)
        page = page[:start]+part+page[stop:]
    check(page.count(MARKS[0]) == page.count(MARKS[1]) == 2, 'Unexpected update navigation.')
    return page


def outputs(site=SITE, items=None, *, page=None, images=None):
    if page is None:
        page = read(site/'index.html')
    targets, faces = public_index(site,page)
    if items is None:
        items = json.loads(read(site/ENTRY_FILE))
    validate(items, targets, faces)
    archive = {}
    for item in items:
        for cid in item.get('cards', []):
            src = faces[cid]['src']
            check((site/src[1:]).is_file() or src[1:] in (images or {}), 'Missing card art: '+src)
            archive[cid] = faces[cid]
    return dict(zip(OUTPUT, (install(site, page, items[0]), render(site, items, targets, faces), feed(items,targets),
                              json.dumps(archive, ensure_ascii=False, indent=2, sort_keys=True) + '\n')))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check', action='store_true')
    mode.add_argument('--build', action='store_true')
    opt = parser.parse_args()
    changed = []
    page, pictures = web_edition.package(read(SITE/'index.html'),lambda name:(SITE/name).read_bytes())
    rendered = outputs(page=page, images=pictures)
    for name, data in pictures.items():
        path = SITE/name
        if path.exists():
            check(path.read_bytes()==data, 'Check the existing image at '+name)
        else:
            changed.append(name)
            if opt.build:
                path.parent.mkdir(exist_ok=True,parents=True)
                path.write_bytes(data)
    for name, content in rendered.items():
        path = SITE/name
        if not path.exists() or read(path)!=content:
            changed.append(name)
            if opt.build:
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(content.encode('utf-8'))
    if changed and opt.check:
        sys.exit('Rebuild before publishing: '+', '.join(changed))
    print('Updated '+', '.join(changed) if changed else 'Guide navigation, public history and RSS are up to date.')


if __name__ == '__main__':
    main()
