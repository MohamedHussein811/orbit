#!/bin/bash
# First stage only: fetches Chromium's toolchains and generates the Android build files.
set -euo pipefail

cd src
# update.py adds the Android compiler-rt runtimes when .gclient targets Android.
echo 'target_os = ["android"]' > .gclient
python3 tools/clang/scripts/update.py
ls third_party/llvm-build/Release+Asserts/lib/clang/*/lib/linux/libclang_rt.builtins-aarch64-android.a
python3 tools/rust/update_rust.py
python3 build/linux/sysroot_scripts/install-sysroot.py --arch=amd64
python3 build/linux/sysroot_scripts/install-sysroot.py --arch=i386
third_party/node/update_node_binaries > /dev/null 2>&1
third_party/node/linux/node-linux-x64/bin/node --version
test -f third_party/node/node_modules/typescript/lib/tsc.js
third_party/jdk/current/bin/java -version

mkdir -p out/gn
CC="$PWD/third_party/llvm-build/Release+Asserts/bin/clang" \
CXX="$PWD/third_party/llvm-build/Release+Asserts/bin/clang++" \
AR="$PWD/third_party/llvm-build/Release+Asserts/bin/llvm-ar" \
LDFLAGS="-fuse-ld=lld" \
  python3 tools/gn/bootstrap/bootstrap.py --skip-generate-buildfiles -j"$(nproc)" -o out/gn/gn

mkdir -p out/Release
../tools/android/args.sh out/Release/args.gn
out/gn/gn gen out/Release | tee out/gn-gen.log
if grep -A1 "Build argument has no effect" out/gn-gen.log; then
  echo "::error::Chromium no longer knows a setting in tools/android/args.gn or args.sh"
  exit 1
fi
out/gn/gn args out/Release --list=enable_extensions_core --short || true
# ninja names one missing source file and stops; an empty stand-in lets the list be complete.
missing=0
while ! plan=$(ninja -C out/Release -n $TARGETS 2>&1); do
  file=$(sed -n "s/^ninja: error: '\([^']*\)', needed by .* missing and no known rule to make it$/\1/p" <<< "$plan")
  if [ -z "$file" ] || [ "$missing" -ge 200 ]; then
    tail -5 <<< "$plan"
    exit 1
  fi
  echo "::error::Source file missing from the archive: $file"
  mkdir -p "$(dirname "out/Release/$file")"
  : > "out/Release/$file"
  missing=$((missing + 1))
done
tail -1 <<< "$plan"
test "$missing" -eq 0
df -h .
