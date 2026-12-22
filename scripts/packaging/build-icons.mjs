// Generate platform icons from the canonical Rume mark with no external packages.
// Draws the same doorway at RGBA quality using Node's built-in zlib.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { ROOT } from './common.mjs'

const out = join(ROOT, 'scripts', 'packaging')
const windowsDir = join(out, 'windows')
const macosDir = join(out, 'macos')
mkdirSync(windowsDir, { recursive: true })
mkdirSync(macosDir, { recursive: true })

function rgba(size) {
  const data = Buffer.alloc(size * size * 4)
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    const i = (y * size + x) * 4
    const oldA = data[i + 3] / 255
    const newA = a / 255
    const outA = newA + oldA * (1 - newA)
    if (outA <= 0) return
    for (let c = 0; c < 3; c++) {
      const source = [r, g, b][c]
      const old = data[i + c]
      data[i + c] = Math.round((source * newA + old * oldA * (1 - newA)) / outA)
    }
    data[i + 3] = Math.round(outA * 255)
  }
  const ellipse = (cx, cy, rx, ry, color) => {
    const [r, g, b, a = 255] = color
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
        if (d <= 1) set(x, y, r, g, b, a)
      }
    }
  }
  const rect = (x0, y0, x1, y1, color) => {
    const [r, g, b, a = 255] = color
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(size, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(size, Math.ceil(x1)); x++) set(x, y, r, g, b, a)
    }
  }
  const line = (x0, y0, x1, y1, width, color) => {
    const [r, g, b, a = 255] = color
    const dx = x1 - x0
    const dy = y1 - y0
    const length = Math.hypot(dx, dy)
    const steps = Math.max(1, Math.ceil(length * 2))
    for (let step = 0; step <= steps; step++) {
      const x = x0 + (dx * step) / steps
      const y = y0 + (dy * step) / steps
      ellipse(x, y, width / 2, width / 2, [r, g, b, a])
    }
  }
  const p = (value) => (value / 128) * size
  const archWidth = p(9)
  // Open doorway arch.
  for (let y = Math.floor(p(31)); y <= Math.ceil(p(64)); y++) {
    for (let x = Math.floor(p(25)); x <= Math.ceil(p(103)); x++) {
      const dx = (x + 0.5 - p(64)) / p(33)
      const dy = (y + 0.5 - p(64)) / p(33)
      const distance = Math.hypot(dx, dy)
      if (distance <= 1 && distance >= 1 - archWidth / p(33) && y <= p(64)) set(x, y, 242, 245, 250, 255)
    }
  }
  line(p(31), p(64), p(31), p(108), archWidth, [242, 245, 250, 255])
  line(p(97), p(64), p(97), p(108), archWidth, [242, 245, 250, 255])
  // Warm center light.
  ellipse(p(64), p(80), p(13.5), p(13.5), [249, 107, 18, 255])
  ellipse(p(64), p(80), p(10), p(10), [255, 138, 61, 255])
  ellipse(p(59.5), p(75.5), p(2.5), p(2.5), [255, 246, 236, 220])
  // Ground shadow, drawn behind the mark.
  const shadow = Buffer.alloc(data.length)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      shadow[i] = data[i]
      shadow[i + 1] = data[i + 1]
      shadow[i + 2] = data[i + 2]
      shadow[i + 3] = data[i + 3]
    }
  }
  return data
}

function png(size) {
  const pixels = rgba(size)
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const chunk = (type, data) => {
    const name = Buffer.from(type)
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0)
    return Buffer.concat([length, name, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buffer) {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function ico(path, sizes) {
  const images = sizes.map((size) => png(size))
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  const entries = []
  let offset = 6 + sizes.length * 16
  sizes.forEach((size, index) => {
    const entry = Buffer.alloc(16)
    entry[0] = size >= 256 ? 0 : size
    entry[1] = size >= 256 ? 0 : size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(images[index].length, 8)
    entry.writeUInt32LE(offset, 12)
    entries.push(entry)
    offset += images[index].length
  })
  writeFileSync(path, Buffer.concat([header, ...entries, ...images]))
}

function icns(path) {
  const entries = []
  for (const [size, type] of [
    [16, 'icp4'],
    [32, 'icp5'],
    [64, 'icp6'],
    [128, 'ic12'],
    [256, 'ic07'],
    [512, 'ic08'],
    [1024, 'ic09'],
  ]) {
    const data = png(size)
    const header = Buffer.alloc(8)
    header.write(type, 0, 4, 'ascii')
    header.writeUInt32BE(data.length + 8, 4)
    entries.push(header, data)
  }
  const body = Buffer.concat(entries)
  const header = Buffer.alloc(8)
  header.write('icns', 0, 4, 'ascii')
  header.writeUInt32BE(body.length + 8, 4)
  writeFileSync(path, Buffer.concat([header, body]))
}

ico(join(windowsDir, 'rume.ico'), [16, 24, 32, 48, 64, 128, 256])
icns(join(macosDir, 'rume.icns'))
console.log('icons written')