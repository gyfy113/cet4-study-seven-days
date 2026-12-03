"""Regenerate the standalone HTML from the GitHub Pages release files."""

from pathlib import Path
import json
import re

site = Path(__file__).resolve().parent
document = (site / 'index.html').read_text(encoding='utf-8')
document = re.sub(r'<link rel="stylesheet" href="([^"?]+)(?:\?[^"]+)?">',
                  lambda match: '<style>\n' + (site / match[1]).read_text(encoding='utf-8') + '</style>', document)
script_tag = r'  <script defer src="([^"?]+)(?:\?[^"]+)?"></script>\n'
dictionary = {}
for path in sorted((site / 'dictionary').glob('*.json')):
    dictionary.update(json.loads(path.read_text(encoding='utf-8')))
if not dictionary:
    raise ValueError('Dictionary shards are missing')
chunks = ['const OFFLINE_DICTIONARY = ' + json.dumps(dictionary, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') + ';']
for match in re.finditer(script_tag, document):
    script = (site / match[1]).read_text(encoding='utf-8')
    assert '</script' not in script.lower()
    chunks.append(script)
document = re.sub(script_tag, '', document)
license_paths = ['NOTICE.md', 'ECDICT-LICENSE.txt', 'OEWN-LICENSE.txt', 'PRINCETON-WORDNET-LICENSE.txt']
licenses = '\n\n'.join('\n'.join(line.rstrip() for line in (site / 'dictionary' / name).read_text(encoding='utf-8').splitlines())
                       for name in license_paths).replace('--', '—')
document = document.replace('</body>', '\n'.join('<script>\n' + code + '\n</script>' for code in chunks) +
                            '\n<!-- Dictionary attribution and licenses\n' + licenses + '\n-->\n</body>')
assert not re.search('<script[^>]+src=|<link[^>]+stylesheet', document)
(site / 'offline.html').write_text(document, encoding='utf-8')
print(len(dictionary), (site / 'offline.html').stat().st_size)
