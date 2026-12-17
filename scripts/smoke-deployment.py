"""Verify an isolated Heroku deployment against its expected Git commit."""

import argparse
from hashlib import sha256
from html.parser import HTMLParser
import json
import re
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID


CONTACT = '/api/v2/contact/'
SMOKE_HEADER = 'X-Elspeth-Smoke-Contact'
UUID4 = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')
RESERVED = {'api', 'admin', 'cms', 'login', 'static', 'media', 'projects'}
MIME_TYPES = {'.js': {'application/javascript', 'text/javascript'}, '.css': {'text/css'}}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError(f'Unexpected redirect from {req.full_url}')


class Deployment:
    def __init__(self, origin):
        self.origin = origin
        self.opener = build_opener(NoRedirects())

    def request(self, path, *, method='GET', data=None, headers=None):
        req = Request(self.origin + path, data=data, headers=headers or {}, method=method)
        with self.opener.open(req, timeout=30) as response:
            if response.url != req.full_url:
                raise RuntimeError(f'{path}: unexpected redirect')
            if response.status != 200:
                raise RuntimeError(f'{path}: HTTP {response.status}')
            return response.headers, response.read()

    def json(self, path):
        return json.loads(self.request(path)[1])

    def check_contact(self, commit):
        headers, _ = self.request(CONTACT, method='OPTIONS')
        target = headers.get(SMOKE_HEADER)
        if target not in ('review-console', 'staging-console'):
            raise RuntimeError('Contact requires a Review App or staging with console email')
        # The contact API accepts UUIDv4-shaped receipts. This is a public retry
        # identifier scoped to one deployment and commit, never a credential.
        digest = sha256(f'{self.origin}/smoke-contact/{commit}'.encode()).digest()
        key = str(UUID(bytes=digest[:16], version=4))
        data = json.dumps({
            'name': 'CI deployment verification', 'email': 'ci@example.invalid',
            'message': f'Non-production smoke check for {commit}',
        }).encode()
        _, body = self.request(CONTACT, method='POST', data=data, headers={
            'Content-Type': 'application/json', 'Idempotency-Key': key, SMOKE_HEADER: target,
        })
        if json.loads(body) != {'message': 'Success'}:
            raise RuntimeError('Contact submission failed')


# Required renderer inputs from PageContentDTO. Extra fields and empty
# collections are valid. A one-element list describes an array. A tuple
# marks a required field whose value may be null.
LINK = {'label': str, 'href': str, 'is_external': bool}
IMAGE = {'asset': {'id': str, 'url': str, 'width': int, 'height': int, 'mime_type': {'image/jpeg', 'image/png', 'image/webp'},
                   'credit': str, 'source_url': str, 'created_at': str},
         'alt_text': str, 'caption': str}
ORDERED = {'id': str, 'page_id': str, 'revision': str, 'sort_order': int}
ENTRY = {**ORDERED, 'title': str, 'eyebrow': str, 'description': str, 'image': (IMAGE,), 'action': (LINK,),
         'metadata': [{'id': str, 'entry_id': str, 'label': str, 'key': str, 'value': str, 'sort_order': int}],
         'is_featured': bool, 'category': (str,), 'published_at': (str,)}
FEATURE = {'page_id': str, 'item_id': (str,)}
SHARED = {
    'copy': [{**ORDERED, 'key': str, 'section': str, 'kind': {'headline', 'subheadline', 'body', 'section_label'},
              'value': str}],
    'images': [{'page_id': str, 'key': str, 'revision': str, 'image': IMAGE}],
    'eyebrows': [{**ORDERED, 'label': str}],
    'trivia': [{**ORDERED, 'label': str, 'value': str}],
}
RENDERERS = {
    'home': {},
    'voiceover': {'roles': [ENTRY], 'feature': FEATURE},
    'music': {
        'feature': {'page_id': str, 'revision': str, 'eyebrow': str, 'title': str, 'description': str,
                    'facts': [{'label': str, 'value': str}], 'image': IMAGE, 'action': LINK},
        'releases': [{**ORDERED, 'title': str, 'year': str, 'format': str, 'description': str,
                      'artwork': IMAGE, 'artwork_title': str, 'action': LINK}],
    },
    'streaming': {'entries': [ENTRY], 'feature': FEATURE,
                  'clips': [{**ORDERED, 'eyebrow': str, 'title': str, 'category': str, 'action': LINK}]},
    'press': {'entries': [ENTRY], 'feature': FEATURE,
              'appearances': [{**ORDERED, 'title': str, 'year': str, 'format': str, 'url': (str,)}]},
    'bio': {'chapters': [{**ORDERED, 'eyebrow': str, 'heading': str, 'body': str}],
            'current_items': [{**ORDERED, 'eyebrow': str, 'title': str, 'description': str, 'link': (LINK,)}]},
}


def check_fields(value, schema, path, page_id):
    if isinstance(schema, tuple):
        if value is None:
            return
        schema = schema[0]
    if isinstance(schema, dict) and isinstance(value, dict):
        for field, expected in schema.items():
            if field not in value or (field == 'page_id' and value[field] != page_id):
                raise RuntimeError(f'{path}.{field}: missing or mismatched field')
            check_fields(value[field], expected, f'{path}.{field}', page_id)
    elif isinstance(schema, list) and isinstance(value, list):
        for index, item in enumerate(value):
            check_fields(item, schema[0], f'{path}[{index}]', page_id)
    elif isinstance(schema, set):
        if not isinstance(value, str) or value not in schema:
            raise RuntimeError(f'{path}: unsupported value')
    elif type(value) is not schema:
        raise RuntimeError(f'{path}: unexpected data type')


def check_registry(pages):
    if (not isinstance(pages, list) or len(pages) != len(RENDERERS)
            or {page.get('kind') for page in pages} != RENDERERS.keys()):
        raise RuntimeError('The registry must contain all six page kinds exactly once')
    ids, slugs = set(), set()
    for page in pages:
        kind, uid, slug = page['kind'], page.get('id'), page.get('slug')
        if not isinstance(uid, str) or not UUID4.fullmatch(uid) or uid in ids:
            raise RuntimeError(f'{kind}: invalid or duplicate registry ID')
        pattern = '' if kind == 'home' else r'[a-zA-Z0-9_-]{1,100}'
        if (not isinstance(slug, str) or not re.fullmatch(pattern, slug)
                or slug in slugs or slug.lower() in RESERVED):
            raise RuntimeError(f'{kind}: invalid or duplicate registry slug')
        check_fields(page, {'title': str, 'primary_action': (LINK,)}, f'registry.{kind}', uid)
        ids.add(uid)
        slugs.add(slug)


class Shell(HTMLParser):
    def __init__(self):
        super().__init__()
        self.root = False
        self.scripts = set()
        self.styles = set()

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == 'div' and attributes.get('id') == 'root':
            self.root = True
        if tag == 'script' and attributes.get('src'):
            self.scripts.add(attributes['src'])
        if tag == 'link' and 'stylesheet' in (attributes.get('rel') or '').lower().split():
            self.styles.add(attributes.get('href'))


def check_assets(deployment, routes, revision):
    assets = {}
    for path in routes:
        shell = Shell()
        shell.feed(deployment.request(path)[1].decode())
        shell.close()
        if not shell.root:
            raise RuntimeError(f'{path}: missing React root')
        if revision['entry'] not in shell.scripts:
            raise RuntimeError(f'{path}: missing build entry script')
        if not shell.styles:
            raise RuntimeError(f'{path}: missing stylesheet')
        for paths, suffix in ((shell.scripts, '.js'), (shell.styles, '.css')):
            for asset in paths:
                if (not asset or not asset.startswith('/static/') or not asset.endswith(suffix)
                        or '..' in asset or asset not in revision['sha256']):
                    raise RuntimeError(f'{path}: unexpected asset {asset}')
                assets[asset] = suffix
    for path, suffix in assets.items():
        headers, body = deployment.request(path)
        mime = headers.get('Content-Type', '').partition(';')[0].strip().lower()
        if mime not in MIME_TYPES[suffix]:
            raise RuntimeError(f'{path}: wrong Content-Type {mime}')
        if not body.strip() or body.lstrip().startswith(b'<'):
            raise RuntimeError(f'{path}: empty or HTML asset')
        if sha256(body).hexdigest() != revision['sha256'][path]:
            raise RuntimeError(f'{path}: build checksum mismatch')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('commit')
    parser.add_argument('--contact', action='store_true', help='Verify console contact on a Review App or staging')
    args = parser.parse_args()
    match = re.fullmatch(r'https://([a-z0-9-]+\.herokuapp\.com)/?', args.url)
    if not match or match[1] == 'elspetheastman.herokuapp.com':
        parser.error('Only HTTPS non-production herokuapp.com origins are accepted')
    if not re.fullmatch('[a-f0-9]{40}', args.commit):
        parser.error('A full expected Git commit is required')

    deployment = Deployment(args.url.rstrip('/'))
    revision = deployment.json('/static/revision.json')
    if revision['commit'] != args.commit:
        raise RuntimeError(f'Wrong deployed commit: {revision["commit"]}')
    if not revision.get('entry') or not isinstance(revision.get('sha256'), dict):
        raise RuntimeError('The deployed build is missing its asset manifest')
    pages = deployment.json('/api/v2/site/').get('pages')
    check_registry(pages)
    routes = ['/login']
    for page in pages:
        path = '/' + page['slug'] if page['slug'] else ''
        routes.extend([path or '/', '/cms' + path])
        content = deployment.json(f'/api/v2/pages/{page["id"]}/')
        if content.get('page') != page:
            raise RuntimeError(f'{page["kind"]}: aggregate page identity differs from the registry')
        check_fields(content, SHARED | RENDERERS[page['kind']], page['kind'], page['id'])
    check_assets(deployment, routes, revision)
    for path in ['/api/skills/', '/api/experience/', '/api/footerstats/',
                 '/api/projects/list/', '/api/projects/paginated/?page=1']:
        deployment.json(path)
    if args.contact:
        deployment.check_contact(args.commit)
    print(f'PASS {match[1]}: commit, public/CMS routes, compiled assets, seeded APIs'
          + (', console contact submission' if args.contact else ''))


main()
