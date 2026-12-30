#!/usr/bin/env python3
"""Clear the executable-stack flag (PT_GNU_STACK) on ELF files, for dlopen on glibc >= 2.41."""
import struct, sys

GNU_STACK = 0x6474E551
PF_X = 1

for path in sys.argv[1:]:
    data = bytearray(open(path, 'rb').read())
    if data[:4] != b'\x7fELF' or data[4] not in (1, 2):
        print(path, ': not ELF')
        continue
    e32 = data[4] == 1
    endian = '<' if data[5] == 1 else '>'
    if e32:
        phoff, = struct.unpack_from(endian + 'I', data, 0x1C)
        phentsize, phnum = struct.unpack_from(endian + 'HH', data, 0x2A)
    else:
        phoff, = struct.unpack_from(endian + 'Q', data, 0x20)
        phentsize, phnum = struct.unpack_from(endian + 'HH', data, 0x36)
    patched = False
    for i in range(phnum):
        off = phoff + i * phentsize
        p_type, = struct.unpack_from(endian + 'I', data, off)
        if p_type == GNU_STACK:
            foff = off + (24 if e32 else 4)  # p_flags offset in phdr
            flags, = struct.unpack_from(endian + 'I', data, foff)
            if flags & PF_X:
                struct.pack_into(endian + 'I', data, foff, flags & ~PF_X)
                patched = True
                print(path, ':', hex(flags), '->', hex(flags & ~PF_X))
    if patched:
        open(path, 'wb').write(data)