import QRCode from "qrcode";

const QR_MAX_BYTES = 2953;

/**
 * Compress walls by rounding coordinates to integers.
 * Reduces bytes by ~60% without losing visual accuracy.
 */
function compressWalls(walls) {
    return walls.map(w => ({
        s: [Math.round(w.start[0]), Math.round(w.start[1])],
        e: [Math.round(w.end[0]),   Math.round(w.end[1])]
    }));
}

export function serializeState({
    floors      = [],
    scale       = 0.05,
    wallHeight  = 3.0,
    exitCells   = [],
    weights     = {},
    annotations = []
}) {
    const payload = {
        v:   "1.0",
        ts:  Date.now(),
        sc:  scale,
        wh:  wallHeight,
        ec:  exitCells,
        wt:  weights,
        an:  annotations,
        fl:  floors.map(f => ({
            fi: f.floorIndex,
            w:  compressWalls(f.walls),
            st: f.stairs || []
        }))
    };

    return JSON.stringify(payload);
}

export async function generateQR(serialized, localIP, port = 8000) {
    const bytes = new TextEncoder().encode(serialized).length;

    let qrContent;
    let mode;
    let url = null;

    if (bytes <= QR_MAX_BYTES) {
        qrContent = serialized;
        mode      = "direct";
    } else {
        // Too large even compressed — use URL mode
        url       = `http://${localIP}:${port}/viewer`;
        qrContent = url;
        mode      = "url";
    }

    const canvas = document.createElement("canvas");
    await QRCode.toCanvas(canvas, qrContent, {
        width:                300,
        margin:               2,
        color:                { dark: "#000000", light: "#ffffff" },
        errorCorrectionLevel: "L"   // L = lowest correction = fits more data
    });

    return { canvas, mode, url, bytes };
}

export async function parseScannedData(scannedText) {
    if (scannedText.startsWith("http")) {
        const res  = await fetch(scannedText);
        const data = await res.json();
        return data;
    } else {
        return JSON.parse(scannedText);
    }
}