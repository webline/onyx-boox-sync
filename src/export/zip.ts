/*
 * Booxidian — minimal ZIP writer for ePub containers.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Hand-rolled instead of a dependency: an ePub needs only a flat archive with an
 * uncompressed `mimetype` entry first, and the plugin must run on mobile (no zlib).
 * Compression uses the web-standard CompressionStream("deflate-raw") — present in
 * Obsidian's Electron, Android WebView and Node 18+ — and falls back to STORE where
 * it is missing, which still yields a valid (just larger) ePub.
 */

export interface ZipEntry {
	name: string;
	data: Uint8Array;
	/** Force STORE (the ePub `mimetype` entry must not be compressed). */
	store?: boolean;
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

export function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
	if (typeof CompressionStream === "undefined") return null;
	try {
		const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
		return new Uint8Array(await new Response(stream).arrayBuffer());
	} catch {
		return null;
	}
}

/** MS-DOS date/time as stored in ZIP headers (local time, 2-second resolution). */
function dosDateTime(d: Date): { time: number; date: number } {
	const year = Math.max(1980, d.getFullYear());
	return {
		time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
		date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
	};
}

/** Build a ZIP archive; entries keep their order (the ePub `mimetype` must be first). */
export async function buildZip(entries: ZipEntry[], when = new Date()): Promise<Uint8Array> {
	const enc = new TextEncoder();
	const { time, date } = dosDateTime(when);
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;

	for (const entry of entries) {
		const name = enc.encode(entry.name);
		// Bit 11 marks a UTF-8 name; keep it off for ASCII so `mimetype` stays byte-exact.
		const flags = /^[\x20-\x7e]*$/.test(entry.name) ? 0 : 0x0800;
		const crc = crc32(entry.data);
		let method = 0;
		let payload = entry.data;
		if (!entry.store && entry.data.length > 0) {
			const deflated = await deflateRaw(entry.data);
			if (deflated && deflated.length < entry.data.length) {
				method = 8;
				payload = deflated;
			}
		}

		const local = new Uint8Array(30 + name.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 20, true);
		lv.setUint16(6, flags, true);
		lv.setUint16(8, method, true);
		lv.setUint16(10, time, true);
		lv.setUint16(12, date, true);
		lv.setUint32(14, crc, true);
		lv.setUint32(18, payload.length, true);
		lv.setUint32(22, entry.data.length, true);
		lv.setUint16(26, name.length, true);
		lv.setUint16(28, 0, true);
		local.set(name, 30);

		const central = new Uint8Array(46 + name.length);
		const cv = new DataView(central.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, 20, true);
		cv.setUint16(6, 20, true);
		cv.setUint16(8, flags, true);
		cv.setUint16(10, method, true);
		cv.setUint16(12, time, true);
		cv.setUint16(14, date, true);
		cv.setUint32(16, crc, true);
		cv.setUint32(20, payload.length, true);
		cv.setUint32(24, entry.data.length, true);
		cv.setUint16(28, name.length, true);
		cv.setUint32(42, offset, true);
		central.set(name, 46);

		locals.push(local, payload);
		centrals.push(central);
		offset += local.length + payload.length;
	}

	const cdSize = centrals.reduce((n, c) => n + c.length, 0);
	const end = new Uint8Array(22);
	const ev = new DataView(end.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, entries.length, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, cdSize, true);
	ev.setUint32(16, offset, true);

	const out = new Uint8Array(offset + cdSize + end.length);
	let pos = 0;
	for (const part of [...locals, ...centrals, end]) {
		out.set(part, pos);
		pos += part.length;
	}
	return out;
}
