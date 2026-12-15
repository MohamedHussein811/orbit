#!/bin/bash
# Runs beside the compile: checks memory and disk every MEMORY_CHECK_SECONDS, prints them every
# MEMORY_WATCH_SECONDS, keeps the peak, and stops the build the normal way (SIGINT to the timeout
# that runs ninja, as when the time budget ends) before the machine runs out of memory or disk, so
# the stage still saves its state and reports why.
# Usage: memory-watch.sh <file holding the timeout's pid> <file for the peak and the stop reason>
set -u
pid_file=$1
report=$2
check=${MEMORY_CHECK_SECONDS:-30}
interval=${MEMORY_WATCH_SECONDS:-600}
percent=${MEMORY_GUARD_PERCENT:-90}
disk_floor_mb=${DISK_GUARD_MB:-3072}

disk_free_mb() { df -Pm "${1:-.}" | awk 'NR == 2 { print $4 }'; }

# Prints "<used MB> <limit MB> <guarded 0/1> <details>". The limit is what the machine can commit:
# RAM plus swap on Linux, the commit limit on Windows. macOS grows swap on disk by itself, so there
# only the disk is guarded.
sample() {
  case "$(uname -s)" in
    Linux)
      awk '/^MemTotal:/ { t = $2 } /^MemAvailable:/ { a = $2 } /^SwapTotal:/ { st = $2 }
           /^SwapFree:/ { sf = $2 }
           END { used = (t - a + st - sf) / 1024; limit = (t + st) / 1024
                 printf "%d %d 1 ram %d/%d MB, swap %d/%d MB\n", used, limit, (t - a) / 1024,
                        t / 1024, (st - sf) / 1024, st / 1024 }' /proc/meminfo
      ;;
    MINGW*|MSYS*)
      # Windows grows a system-managed page file while the disk has room, so the commit limit is a
      # hard limit only once C: is nearly full.
      local c_free
      c_free=$(disk_free_mb /c)
      powershell.exe -NoProfile -NonInteractive -Command '
        $o = Get-CimInstance Win32_OperatingSystem
        $p = (Get-CimInstance Win32_PageFileUsage | Measure-Object AllocatedBaseSize -Sum).Sum
        "{0} {1} {2} {3} {4}" -f [int](($o.TotalVirtualMemorySize - $o.FreeVirtualMemory) / 1024),
          [int]($o.TotalVirtualMemorySize / 1024), [int](($o.TotalVisibleMemorySize - $o.FreePhysicalMemory) / 1024),
          [int]($o.TotalVisibleMemorySize / 1024), [int]$p' | tr -d '\r' |
        awk -v c="$c_free" '{ printf "%d %d %d commit %d/%d MB, ram %d/%d MB, page file %d MB, C: free %d MB\n",
                              $1, $2, (c < 3072), $1, $2, $3, $4, $5, c }'
      ;;
    Darwin)
      local page free inactive total avail
      page=$(sysctl -n hw.pagesize)
      free=$(vm_stat | awk '/Pages free/ { gsub(/\./, "", $3); print $3 }')
      inactive=$(vm_stat | awk '/Pages inactive/ { gsub(/\./, "", $3); print $3 }')
      total=$(($(sysctl -n hw.memsize) / 1048576))
      avail=$(((free + inactive) * page / 1048576))
      echo "$((total - avail)) $total 0 ram $((total - avail))/$total MB, $(sysctl -n vm.swapusage)"
      ;;
  esac
}

stop_build() {
  echo "stopped the build: $1" >> "$report"
  echo "memory-watch: stopping the build: $1"
  kill -INT "$(cat "$pid_file")" 2> /dev/null
  case "$(uname -s)" in
    MINGW*|MSYS*) sleep 200; bash "$(dirname "$0")/stop-windows-tools.sh" > /dev/null 2>&1 ;;
  esac
}

peak=0
peak_details=""
last_print=$SECONDS
while sleep "$check"; do
  [ -s "$pid_file" ] || continue
  kill -0 "$(cat "$pid_file")" 2> /dev/null || exit 0
  read -r used limit guarded details < <(sample)
  disk=$(disk_free_mb .)
  if [ "${used:-0}" -gt "$peak" ]; then
    peak=$used
    peak_details="$(date -u +%H:%M) $details, build disk free $disk MB"
    echo "peak: $peak_details" > "$report"
  fi
  if [ $((SECONDS - last_print)) -ge "$interval" ]; then
    last_print=$SECONDS
    echo "memory-watch: $(date -u +%H:%M) $details, build disk free $disk MB"
  fi
  if [ "${disk:-0}" -lt "$disk_floor_mb" ]; then
    stop_build "build disk free $disk MB (floor $disk_floor_mb MB); $details"
    exit 0
  fi
  if [ "${guarded:-0}" = 1 ] && [ $((used * 100)) -ge $((limit * percent)) ]; then
    stop_build "memory $used of $limit MB (guard $percent%); $details"
    exit 0
  fi
done
