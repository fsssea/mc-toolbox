#!/usr/bin/env python3
"""把 extensions/<名字>/ 打包成 .mctoolbox（ZIP 改名），并写入 checksums.json。

用法：
    python3 extensions/build.py            # 全部
    python3 extensions/build.py text-replace
"""
import hashlib, json, os, sys, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, 'dist')
SKIP = {'checksums.json'}


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def collect(folder):
    files = []
    for base, _dirs, names in os.walk(folder):
        for n in sorted(names):
            if n.startswith('.') or n in SKIP:
                continue
            full = os.path.join(base, n)
            rel = os.path.relpath(full, folder).replace(os.sep, '/')
            files.append((rel, full))
    files.sort()
    return files


def build(folder):
    manifest_path = os.path.join(folder, 'mctoolbox.json')
    if not os.path.isfile(manifest_path):
        raise SystemExit('缺少 mctoolbox.json：' + folder)
    with open(manifest_path, encoding='utf-8') as f:
        m = json.load(f)
    eid, ver = m['id'], m['version']

    files = collect(folder)
    checksums = {'algo': 'sha256', 'files': {rel: sha256(full) for rel, full in files}}

    os.makedirs(DIST, exist_ok=True)
    out = os.path.join(DIST, '%s-%s.mctoolbox' % (eid, ver))
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        with open(manifest_path, 'rb') as mf:
            z.writestr('mctoolbox.json', mf.read())
        for rel, full in files:
            if rel == 'mctoolbox.json':
                continue
            z.write(full, rel)
        z.writestr('checksums.json', json.dumps(checksums, ensure_ascii=False, indent=2) + '\n')
    print('生成 %s（%d 个文件，%.1f KB）' % (os.path.relpath(out, ROOT), len(files) + 1, os.path.getsize(out) / 1024))
    return out


def main():
    names = sys.argv[1:] or [d for d in sorted(os.listdir(ROOT))
                             if os.path.isdir(os.path.join(ROOT, d)) and d != 'dist']
    for n in names:
        build(os.path.join(ROOT, n))


if __name__ == '__main__':
    main()
