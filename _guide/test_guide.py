"""Offline checks. These use a disposable repository, never a real remote."""
import json
import base64
import os
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

import edition
from desk import BUILD, Desk
from guide import ADDRESS, ART_FILE, ENTRY_FILE, MARKS, SITE, feed, install, outputs, public_index, read, validate


def git(folder, *args):
    env = dict(os.environ, GIT_AUTHOR_NAME='Guide test', GIT_COMMITTER_NAME='Guide test',
               GIT_COMMITTER_EMAIL='guide@example.org',GIT_AUTHOR_EMAIL='guide@example.org')
    return subprocess.check_output(['git','-C',str(folder),*args],env=env,stderr=subprocess.PIPE)


def fixture(folder,retired=None,export=None,omit=''):
    # Include only this feature's sources, the guide and enough public art to exercise the full path.
    repo = folder/'website'
    repo.mkdir()
    git(repo,'init','--quiet','--initial-branch=main')
    for name in ['index.html','updates/index.html','updates/feed.xml',ENTRY_FILE,ART_FILE,'favicon.svg',
                 *['_guide/'+x for x in BUILD],
                 'assets/updates/instrument-medium.woff2','assets/updates/instrument-regular.woff2']:
        dest = repo/name
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes((SITE/name).read_bytes())
    if retired:
        items=json.loads(read(repo/ENTRY_FILE))
        for index,key in enumerate(retired):
            items[index]['targets'][0]=key
        (repo/ENTRY_FILE).write_text(json.dumps(items),encoding='utf8')
    if export:
        (repo/'index.html').write_bytes(export.encode('utf-8'))
        for name in [*edition.COVERS,edition.ART]:
            out=repo/name
            out.parent.mkdir(parents=True,exist_ok=True)
            out.write_bytes((SITE/name).read_bytes())
    for image in (SITE/'assets/guide/images').iterdir():
        if image.name==omit: continue
        if image.suffix not in ('.jpg','.webp','.png'): continue
        dest = repo/'assets/guide/images'/image.name
        dest.parent.mkdir(parents=True,exist_ok=True)
        try: os.link(image,dest)
        except OSError: dest.write_bytes(image.read_bytes())
    (repo/'.gitattributes').write_text('* -text\n',encoding='ascii')
    git(repo,'add','.')
    git(repo,'commit','-qm','Original')
    origin = folder/'remote.git'
    git(repo,'clone','--bare','--quiet','.',str(origin))
    return origin


def local(folder,origin):
    desk = Desk(folder, str(origin))
    desk.public.git('config','user.name','Guide test')
    desk.public.git('config','user.email','guide@example.org')
    desk.sync()
    return desk


def draft():
    return {'fields':{'kind':'banlist','title':'Test the new list','body':'How the change affects opening hands.',
                      'effective':'2091-01-01','targets':['d-the-math'],'cards':['25096909']},
            'private':'PRIVATE_DRAFT_NEVER_UPLOAD'}


class Site(unittest.TestCase):
    def setUp(self):
        self.page=read(SITE/'index.html')
        self.items=json.loads(read(SITE/ENTRY_FILE))
        self.targets,self.faces=public_index(SITE,self.page)

    def test_reproducible_and_linked(self):
        for path,text in outputs().items():
            self.assertEqual(text==read(SITE/path),True,path+' differs')
        self.assertEqual(self.page.count(MARKS[0]),2)
        self.assertEqual(self.page.count('href="'+ADDRESS+'"'),1)
        self.assertEqual(install(SITE,self.page,self.items[0])==self.page,True)
        ids = [item['id'] for item in self.items]
        for entry in self.items:
            for target in entry['targets']:
                self.assertEqual(self.page.count('id="'+target+'"'),1)
        rss=ET.fromstring(read(SITE/'updates/feed.xml'))
        self.assertEqual([x.text for x in rss.findall('./channel/item/guid')],[ADDRESS+'#update-'+key for key in ids])

    def test_invalid_public_inputs(self):
        for bad in [dict(id='../escape'),dict(kind='other'),dict(date='2091-12-30'),dict(effective='2027-02-29'),
                    dict(title='   '),dict(cards=['unknown']),dict(targets=[]),dict(targets=['d-not-present']),
                    dict(private='Never'),dict(links=[{'url':'javascript:alert(1)','text':'Try'}]),
                    dict(links=[{'url':'https://x.com@somewhere.org','text':'Source'}])]:
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                validate([{**self.items[0],**bad}],self.targets,self.faces)
        with self.assertRaises(ValueError):
            validate(self.items*2,self.targets,self.faces)
        with self.assertRaises(ValueError):
            validate(self.items[::-1],self.targets,self.faces)

    def test_untrusted_prose_is_text(self):
        item={**self.items[0],'title':'A <bad> "title"','body':'</article><script>leak()</script> & <test>'}
        result=outputs(SITE,[item])
        self.assertNotIn('<script>leak()',result['updates/index.html'])
        self.assertIn('&lt;script&gt;',result['updates/index.html'])
        self.assertNotIn('<script>leak()',ET.fromstring(feed([item],self.targets)).findtext('./channel/item/description'))

    def test_packaging_only_recognised_exports(self):
        def asset(name):
            return (SITE/name).read_bytes()
        images=[]
        for i,path in enumerate(sorted((SITE/'assets/guide/images').glob('*.jpg'))[:7]):
            encoded=base64.b64encode(path.read_bytes()).decode()
            images.append(f'<image id="p{i}" href="data:image/jpeg;base64,{encoded}"/>')
        sample=('<meta name="neue-site" content="1"><meta property="og:type" content="article">'
                '<meta property="og:url" content="https://labrynth.info/">'
                '<meta http-equiv="Content-Security-Policy" content="frame-src https://play.labrynth.info; '
                "img-src data: blob:; script-src 'unsafe-inline' data: blob:;"+'">'
                '<title>Raise Moon Labrynth · Player’s guide</title><div id="guide-component"></div>'
                +''.join(images)+'<script>'+read(SITE/edition.ART)+'</script>')
        page,pictures=edition.package(sample,asset)
        self.assertEqual(len(pictures),len(images))
        self.assertIn('name="twitter:image"',page)
        self.assertIn('integrity="sha256-',page)
        self.assertTrue(all(asset(k)==v for k,v in pictures.items()))
        self.assertEqual(edition.package(page,asset),(page,{}))
        for bad in [sample.replace('</script>','x</script>'),'<link rel="canonical">'+sample]:
            with self.assertRaises(ValueError): edition.package(bad,asset)
        with self.assertRaises(ValueError): edition.package(sample,lambda n:b'unapproved')


class PrivateDesk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.folder=Path(cls.tmp.name)
        cls.origin=fixture(cls.folder)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def setUp(self):
        self.desk=local(self.folder/self._testMethodName,self.origin)

    def test_invalid_draft_is_ok_but_cannot_publish(self):
        d=self.desk.save({'private':'An idea','fields':{'kind':'format'}})
        self.assertEqual(self.desk.state()['drafts'][0],d)
        with self.assertRaises(ValueError): self.desk.review(d)
        with self.assertRaises(ValueError): self.desk.publish(d)
        self.desk.discard(d)
        self.assertFalse(self.desk.state()['drafts'])

    def test_retired_links_can_be_fixed_together(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            fixes={'d-before/the-list':'d-the-deck-on-one-page','d-old/toon':'d-mastery/toon-choice'}
            desk=local(folder/'private',fixture(folder,fixes))
            state=desk.state()
            self.assertEqual(len(state['missing']),2)
            saved=desk.save(draft())
            with self.assertRaises(ValueError): desk.review(saved)
            with self.assertRaises(ValueError): desk.publish_links({})
            with self.assertRaises(ValueError): desk.review_links({'head':desk.head,'changes':{}})
            with self.assertRaises(ValueError): desk.review_links({'head':desk.head,'changes':{**fixes,'d-old/toon':'d-not-in-guide'}})
            proposal=desk.review_links({'head':desk.head,'changes':fixes})
            self.assertEqual(proposal['count'],2)
            self.assertNotIn(saved['private'],proposal['html'])
            desk.publish_links({'review':proposal['review']})
            latest=desk.sync()
            self.assertFalse(latest['missing'])
            self.assertEqual(latest['drafts'],[saved])
            for old,new in zip(state['entries'],latest['entries']):
                self.assertEqual(new,{**old,'targets':[fixes.get(x,x) for x in old['targets']]})
            with self.assertRaises(ValueError): desk.publish_links({'review':proposal['review']})

    def test_restore_navigation_after_export_without_posting(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            original=read(SITE/'index.html')
            # Strip exactly the inserted tags. The original export's CRLF
            # after the title belongs to the source, not the inserted line.
            start=original.index('\n<meta name="guide-edition"')
            end=original.index('>',original.index('type="application/rss+xml"',start))+1
            export=original[:start]+original[end:]
            desk=local(folder/'private',fixture(folder,export=export))
            self.assertTrue(desk.state()['refresh'])
            saved=desk.save(draft())
            with self.assertRaises(ValueError): desk.review(saved)
            proposal=desk.review_links({'head':desk.head,'changes':{}})
            desk.publish_links({'review':proposal['review']})
            after=desk.sync()
            self.assertFalse(after['refresh'])
            self.assertEqual(after['drafts'],[saved])
            self.assertTrue(read(desk.site/'index.html')==original)
            self.assertEqual(read(desk.site/ENTRY_FILE),read(SITE/ENTRY_FILE))
            self.assertEqual(read(desk.site/'updates/feed.xml'),read(SITE/'updates/feed.xml'))

    def test_stale_edits_and_preview(self):
        d=self.desk.save(draft())
        d['fields']['title']='A stale test'
        d=self.desk.save(d)
        review=self.desk.review(d)
        self.assertNotIn(d['private'], review['html'])
        d2=self.desk.save({**d,'private':'New note'})
        with self.assertRaises(ValueError): self.desk.save(d)
        with self.assertRaises(ValueError): self.desk.discard(d)
        with self.assertRaises(ValueError): self.desk.publish({**d2, 'review':review['review']})

    def test_review_to_publication_and_conflict(self):
        peer=local(self.folder/'competing',self.origin)
        draft2=draft()
        draft2['fields']['title']='Different note'
        other=peer.save(draft2)
        old=peer.review(other)
        saved=self.desk.save(draft())
        review=self.desk.review(saved)
        result=self.desk.publish({**saved,'review':review['review']})
        with self.assertRaises(ValueError): peer.publish({**other,'review':old['review']})
        self.assertEqual(peer.state()['drafts'][0],other)
        self.assertEqual(result['url'],review['url'])
        state=self.desk.sync()
        self.assertEqual(state['head'],result['commit'])
        self.assertEqual(state['entries'][0]['effective'],'2091-01-01')
        self.assertEqual(len(state['drafts']),0)
        for name in [ENTRY_FILE,ART_FILE,'index.html','updates/index.html','updates/feed.xml']:
            published=git(self.origin,'show','main:'+name).decode()
            self.assertNotIn('PRIVATE_DRAFT_NEVER_UPLOAD',published)
            self.assertNotIn('Different note',published)
        entry=state['entries'][0]
        edit=draft()
        edit['fields']['body']='A correction.'
        edit.update(source=entry['id'],head=state['head'])
        new=self.desk.save(edit)
        revision=self.desk.review(new)
        self.assertEqual(review['url'],revision['url'])
        self.desk.publish({**new,'review':revision['review']})
        revised=self.desk.sync()
        self.assertEqual(len(state['entries']),len(revised['entries']))
        self.assertEqual(revised['entries'][0]['body'],'A correction.')
        self.assertEqual(revised['entries'][0]['date'],entry['date'])


if __name__=='__main__':
    unittest.main()
