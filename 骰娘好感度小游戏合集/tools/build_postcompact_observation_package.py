"""Package read-only post-compaction correlation tools, without runtime/data."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parents[1]
area = root / 'tmp/postcompact-observation-20261023'
area.mkdir(parents=True, exist_ok=True)
archive = area / '压缩后写入与档案核对-只读-20261023.zip'
names = ['压缩后写入与档案核对-只读.ps1', 'analyze_storage_readonly.py', 'observe_storage_growth_readonly.py']
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as output:
    for name in names:
        source = root / 'tools' / name
        data = source.read_bytes()
        if name.endswith('.ps1'):
            data = source.read_text(encoding='utf-8-sig').encode('utf-8-sig')
        output.writestr(name, data)
    output.writestr('README.md', (root / 'docs/压缩后写入与档案核对-20261023.md').read_bytes())
with zipfile.ZipFile(archive) as check:
    assert check.testzip() is None
result = {'archive': str(archive), 'bytes': archive.stat().st_size,
          'sha256': hashlib.sha256(archive.read_bytes()).hexdigest().upper()}
(area / 'package.json').write_text(json.dumps(result, ensure_ascii=True, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=True))
