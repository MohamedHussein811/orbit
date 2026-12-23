"""Stops a build whose native code needs a newer arm64 processor than the first ones (Armv8.0).

Usage: check-cpu.py <apk>
Counts load-acquire instructions of Armv8.3 (LDAPR, LDAPRB, LDAPRH) in the executable part of
libchrome.so. The compiler uses them everywhere once the build asks for a newer processor, and Orbit
then closes at launch on phones without them.
"""
import re
import struct
import sys
import zipfile

LDAPR = re.compile(rb"[\xc0-\xc3]\xbf[\x38\x78\xb8\xf8]")
LIMIT = 100

with zipfile.ZipFile(sys.argv[1]) as apk:
    name = next((n for n in apk.namelist() if n.endswith("libchrome.so")), None)
    if name is None:
        print("::error::libchrome.so is not in this APK")
        sys.exit(1)
    library = apk.read(name)

offset, count = struct.unpack_from("<Q", library, 32)[0], struct.unpack_from("<H", library, 56)[0]
found = size = 0
for index in range(count):
    kind, flags, start, _, _, length = struct.unpack_from("<IIQQQQ", library, offset + 56 * index)
    if kind == 1 and flags & 1:
        size += length
        found += sum(1 for match in LDAPR.finditer(library, start, start + length) if match.start() % 4 == 1)
print(f"{name}: {size // 1048576} MB of code, {found} Armv8.3 instructions (limit {LIMIT})")
if found > LIMIT:
    print("::error::This build does not start on Armv8.0 phones. Look for a raised processor requirement in build/config/compiler/BUILD.gn")
    sys.exit(1)
