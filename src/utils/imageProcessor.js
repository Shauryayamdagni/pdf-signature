/**
 * Processes a signature image to remove the white background and optionally crop transparent margins.
 * @param {HTMLImageElement} imageObj - The preloaded HTML Image object.
 * @param {number} threshold - Threshold value between 0 and 255. Pixels with RGB values >= threshold are made transparent.
 * @param {boolean} autoCrop - Whether to crop away fully transparent borders.
 * @returns {string} - Base64 Data URL of the processed image.
 */
export function processSignatureImage(imageObj, threshold, autoCrop = true) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (!ctx) {
        return imageObj.src;
    }

    canvas.width = imageObj.naturalWidth || imageObj.width;
    canvas.height = imageObj.naturalHeight || imageObj.height;

    ctx.drawImage(imageObj, 0, 0);

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    const len = data.length;

    // 1. Remove white background
    for (let i = 0; i < len; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        // Average intensity of RGB channels (or use luminance: 0.299r + 0.587g + 0.114b)
        const intensity = (r + g + b) / 3;

        if (intensity >= threshold) {
            data[i + 3] = 0; // Alpha = 0 (fully transparent)
        }
    }

    ctx.putImageData(imageData, 0, 0);

    // 2. Auto crop transparent margins
    if (autoCrop) {
        let minX = canvas.width;
        let minY = canvas.height;
        let maxX = 0;
        let maxY = 0;
        let hasContent = false;

        const width = canvas.width;
        const height = canvas.height;

        // Re-check alpha values since we just modified them
        const freshImageData = ctx.getImageData(0, 0, width, height);
        const freshData = freshImageData.data;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const index = (y * width + x) * 4;
                const alpha = freshData[index + 3];

                if (alpha > 0) {
                    hasContent = true;
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (hasContent) {
            const cropWidth = maxX - minX + 1;
            const cropHeight = maxY - minY + 1;

            const cropCanvas = document.createElement('canvas');
            cropCanvas.width = cropWidth;
            cropCanvas.height = cropHeight;
            const cropCtx = cropCanvas.getContext('2d');

            if (cropCtx) {
                // Draw the cropped section onto the crop canvas
                cropCtx.drawImage(
                    canvas,
                    minX, minY, cropWidth, cropHeight, // source rectangle
                    0, 0, cropWidth, cropHeight       // destination rectangle
                );
                return cropCanvas.toDataURL('image/png');
            }
        }
    }

    return canvas.toDataURL('image/png');
}
