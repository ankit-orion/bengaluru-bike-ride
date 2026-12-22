#!/bin/sh
# Downloads the Microsoft Rocketbox files the people are made from (about 1.2 GB of FBX and TGA) into <dest dir>.
#   sh pipeline/people/fetch.sh <dest dir>      then      node pipeline/people/convert.mjs <dest dir>
# sources.tsv lists: path in the repository, path under <dest dir>, size in bytes. Files already there at the right size are skipped.
# Nothing downloaded is run; the files are only read by convert.mjs. Keep <dest dir> outside the project.
set -eu
dest="${1:?usage: sh pipeline/people/fetch.sh <dest dir>}"
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$dest/fbx" "$dest/tex" "$dest/anim"
while IFS="$(printf '\t')" read -r src dst size; do
  [ -n "$src" ] || continue
  cur=$(stat -f %z "$dest/$dst" 2>/dev/null || stat -c %s "$dest/$dst" 2>/dev/null || echo 0)
  [ "$cur" = "$size" ] && continue
  url="https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/$(printf %s "$src" | sed 's/ /%20/g')"
  curl -sS -L --retry 3 -A "asset-fetch/1.0" -o "$dest/$dst" "$url"
  cur=$(stat -f %z "$dest/$dst" 2>/dev/null || stat -c %s "$dest/$dst" 2>/dev/null || echo 0)
  [ "$cur" = "$size" ] || echo "size mismatch: $dst is $cur bytes, expected $size" >&2
done < "$here/sources.tsv"
