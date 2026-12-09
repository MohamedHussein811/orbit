#!/bin/bash
# Makes the H.264 + AAC test media for media-check.mjs in the given folder: a 6-second MP4 file, the
# same as fragmented MP4 for Media Source, and an HLS playlist with MPEG-TS segments.
# Usage: media-files.sh <folder>
set -euo pipefail
dir=$1
mkdir -p "$dir/hls"
encode=(-hide_banner -loglevel error -y
  -f lavfi -i testsrc2=size=640x360:rate=30 -f lavfi -i sine=frequency=440:sample_rate=44100 -t 6
  -c:v libx264 -profile:v main -level 3.0 -pix_fmt yuv420p -g 30 -c:a aac -b:a 96k)
ffmpeg "${encode[@]}" -movflags +faststart "$dir/plain.mp4"
ffmpeg "${encode[@]}" -movflags frag_keyframe+empty_moov+default_base_moof "$dir/frag.mp4"
ffmpeg "${encode[@]}" -f hls -hls_time 2 -hls_playlist_type vod "$dir/hls/index.m3u8"
echo '<!DOCTYPE html><title>Orbit media check</title>' > "$dir/index.html"
ls -l "$dir" "$dir/hls"
