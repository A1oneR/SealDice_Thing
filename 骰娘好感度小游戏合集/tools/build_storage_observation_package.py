"""Package only the read-only observation tools; no runtime or database changes."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parents[1]
area = root / 'tmp/storage-growth-window-20261022'
area.mkdir(parents=True, exist_ok=True)
names = ['检查新增存档写入-只读.ps1', 'observe_storage_growth_readonly.py', 'analyze_storage_readonly.py']
archive = area / '存档新增写入-只读采样-20261022.zip'
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as output:
    for name in names:
        source = root / 'tools' / name
        data = source.read_bytes()
        if name.endswith('.ps1'):
            data = source.read_text(encoding='utf-8-sig').encode('utf-8-sig')
        output.writestr(name, data)
    output.writestr('README.md', (root / 'docs/新增存档写入只读采样-20261022.md').read_bytes())
with zipfile.ZipFile(archive) as check:
    assert check.testzip() is None
result = {'archive': str(archive), 'bytes': archive.stat().st_size,
          'sha256': hashlib.sha256(archive.read_bytes()).hexdigest().upper()}
(area / 'package.json').write_text(json.dumps(result, ensure_ascii=True, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=True))
