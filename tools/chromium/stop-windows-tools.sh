#!/bin/bash
# Stops ninja and the compilers it started on Windows, which keep the compile log pipe open after
# ninja itself stops.
taskkill //F //T //IM ninja.exe
taskkill //F //IM clang-cl.exe
taskkill //F //IM lld-link.exe
taskkill //F //IM python3.exe
taskkill //F //IM python.exe
