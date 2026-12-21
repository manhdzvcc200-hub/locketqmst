"""Download the public Freehihi originals without account/session endpoints.

Run with a Python environment that has Pillow. Reuses verified PNGs on reruns.
"""
import argparse
import concurrent.futures
import hashlib
import json
import pathlib
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
CATALOG_URL = 'https://photo.freehihi.com/api/images'
SOURCE_URL = 'https://photo.freehihi.com/frames'
CDN_URL = 'https://cdn.freehihi.com/'
ASSET_DIR = ROOT / 'source-assets/photobooth'
MANIFEST = ROOT / 'public/photobooth-library.json'


def read_url(url):
    request = urllib.request.Request(url, headers={'Accept': 'application/json' if url == CATALOG_URL else 'image/png'})
    with urllib.request.urlopen(request, timeout=90) as response:
        if urllib.parse.urlsplit(response.url).hostname not in {'photo.freehihi.com', 'cdn.freehihi.com'}:
            raise ValueError('Unexpected asset host')
        return response.read()


def verify_png(path):
    with path.open('rb') as stream:
        if stream.read(8) != b'\x89PNG\r\n\x1a\n':
            raise ValueError('Asset is not an original PNG')
    with Image.open(path) as image:
        if image.format != 'PNG':
            raise ValueError('Asset is not PNG')
        width, height = image.size
        has_alpha = 'A' in image.getbands() or 'transparency' in image.info
        image.verify()
    data = path.read_bytes()
    return {'width': width, 'height': height, 'bytes': len(data),
            'sha256': hashlib.sha256(data).hexdigest(), 'hasAlpha': has_alpha}


def download_one(item):
    filename = item.get('filename', '')
    if not re.fullmatch(r'[A-Za-z0-9_-]+\.png', filename):
        return None, {'sourceId': item.get('id'), 'filename': filename, 'error': 'Unsafe filename'}
    url = CDN_URL + urllib.parse.quote(filename)
    path = ASSET_DIR / filename
    details = None
    if path.is_file():
        try:
            details = verify_png(path)
        except Exception:
            pass
    if details is None:
        for attempt in range(3):
            try:
                data = read_url(url)
                temporary = path.with_suffix('.partial')
                temporary.write_bytes(data)
                details = verify_png(temporary)
                temporary.replace(path)
                break
            except (OSError, ValueError, urllib.error.URLError) as error:
                if attempt == 2:
                    return None, {'sourceId': item.get('id'), 'name': item.get('name', ''),
                                  'url': url, 'error': str(error)[:240]}
                time.sleep(attempt + 1)
    return {'id': 'freehihi-' + str(item['id']), 'sourceId': item['id'],
            'name': item.get('name', filename), 'source': SOURCE_URL, 'url': url,
            'imageUrl': '/assets/photobooth/' + filename, 'filename': filename,
            'category': item.get('category', {}).get('name', ''),
            'categoryId': item.get('category_id'), 'frameType': item.get('frame'),
            'layoutType': item.get('layout_type'), 'windows': [],
            **details}, None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalog', type=pathlib.Path, help='Use a saved public /api/images JSON response')
    args = parser.parse_args()
    raw = args.catalog.read_bytes() if args.catalog else read_url(CATALOG_URL)
    catalog = json.loads(raw)
    if not isinstance(catalog, list):
        raise ValueError('Unexpected public catalog format')
    if len({item.get('filename') for item in catalog}) != len(catalog):
        raise ValueError('Duplicate filenames in catalog')
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    records, failed = {}, []
    started = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(download_one, item) for item in catalog]
        for count, pending in enumerate(concurrent.futures.as_completed(futures), 1):
            frame, failure = pending.result()
            if frame:
                records[frame['sourceId']] = frame
            else:
                failed.append(failure)
            if count % 20 == 0 or count == len(catalog):
                print(json.dumps({'processed': count, 'total': len(catalog), 'downloaded': len(records),
                                  'failed': len(failed), 'seconds': round(time.monotonic() - started)}), flush=True)
    frames = [records[item['id']] for item in catalog if item['id'] in records]
    manifest = {'version': 1, 'source': SOURCE_URL, 'catalogUrl': CATALOG_URL,
                'generatedAt': datetime.now(timezone.utc).isoformat(),
                'catalogCount': len(catalog), 'downloadedCount': len(frames),
                'totalBytes': sum(frame['bytes'] for frame in frames), 'failed': failed, 'frames': frames}
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({key: manifest[key] for key in ['catalogCount', 'downloadedCount', 'totalBytes', 'failed']}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
