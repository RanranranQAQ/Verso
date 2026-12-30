"""Build a pinned offline English-Chinese lexicon. No runtime network access."""
import csv, gzip, hashlib, io, json, os, re, sys
from pathlib import Path
from urllib.request import urlopen

revision = "39cfb9672c0906b63569e0453c2e6abfb9ab182a"
source = "https://raw.githubusercontent.com/skywind3000/ECDICT/" + revision + "/"
cache = Path(os.getenv("VERSO_DICT_SOURCE", "node_modules/.cache/ecdict"))
out = Path("dist/dictionary")
out.mkdir(parents=True, exist_ok=True)
cache.mkdir(parents=True, exist_ok=True)

def get(name, sha):
    path = cache / name
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen(source + name, timeout=120) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(name + " does not match pinned revision")
    if not path.exists():
        path.write_bytes(data)
    return data

license_text = get("LICENSE", "f8552dd246f61a4e064569eae6194a01c6b3d63b03bf27c6ca863593c549ed0f")
data = get("ecdict.csv", "d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc")
(out/"LICENSE.txt").write_bytes(("ECDICT https://github.com/skywind3000/ECDICT/tree/"+revision+"\nAdapted for offline lookup by Verso.\n\n").encode()+license_text)
buckets = [{} for _ in range(512)]
for row in csv.reader(io.TextIOWrapper(io.BytesIO(data),encoding="utf-8-sig")):
    word = " ".join(row[0].lower().replace("’","'").split())
    if not row[3] or not re.fullmatch(r"[a-z][a-z0-9. '\-]{0,79}",word) or len(word.split())>6:
        continue
    base = next((item[2:] for item in row[10].split("/") if item.startswith("0:")), "")
    value = [row[1],row[3].replace(r"\n","\n").strip(),base]
    index=0
    for c in word:
        index=(index*31+ord(c))%512
    if word==row[0] or word not in buckets[index]:
        buckets[index][word]=value
for index,bucket in enumerate(buckets):
    raw=json.dumps(bucket,ensure_ascii=False,separators=(',',':')).encode()
    (out/(str(index)+'.bin')).write_bytes(gzip.compress(raw, compresslevel=6,mtime=0))
print(sum(map(len,buckets)), "offline dictionary entries")
(out/"revision").write_text(revision)
