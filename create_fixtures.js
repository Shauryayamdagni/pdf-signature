import fs from 'fs';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

async function createFixtures() {
    console.log('Generating test fixtures...');

    // 1. Create a 3-page test PDF document
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    for (let i = 1; i <= 3; i++) {
        const page = pdfDoc.addPage([600, 800]);

        // Header
        page.drawText(`SignPDF Test Document — Page ${i}`, {
            x: 50,
            y: 740,
            size: 20,
            font,
            color: rgb(0, 0.46, 0.87), // Notion active blue
        });

        // Content body
        page.drawText(`This is page ${i} of a multi-page PDF generated dynamically.`, {
            x: 50,
            y: 690,
            size: 14,
            color: rgb(0.12, 0.12, 0.12),
        });

        page.drawText('Use this PDF to test positioning, page ranges, and high-fidelity output compilation.', {
            x: 50,
            y: 660,
            size: 11,
            color: rgb(0.35, 0.35, 0.35),
        });

        // Draw page divisions
        page.drawRectangle({
            x: 50,
            y: 100,
            width: 500,
            height: 500,
            borderColor: rgb(0.85, 0.85, 0.85),
            borderWidth: 1,
        });

        page.drawText('[Canvas Placement Area]', {
            x: 230,
            y: 350,
            size: 14,
            color: rgb(0.6, 0.6, 0.6),
        });
    }

    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync('test_document.pdf', pdfBytes);
    console.log('Successfully created test_document.pdf');

    // 2. Create a mock signature image (white background with a black scribble)
    // Base64 for a 150x80 PNG representing a simple cursive signature scribble on solid white background
    const sigBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAJYAAABQCAMAAAD2E+B4AAAABGdBTUEAALGPC/xhBQAAACBjSFJN' +
        'AAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAABhWlDQ1BJQ0MgcHJvZmlsZQAA' +
        'aJw9kU0oRFEUx39mMsZEUpSykp2NshhCipmPkhgpK0ZZzJt5es2beXrvzRtZKBshW9nIwsJCsbSw' +
        'sbCwsLCwsLKwkYVioVhYmPecN/PM3Vvdzjn/c//3vOfce48QayZVc1oJkLFZ1R+MCKuoqEjMPmEE' +
        'IYRQEFEFM7OmHwqGcfVxbcvzexFv1TfK+tqP/3qtsjFosRkQu0RZNQt4knhLg1UnvCdcx/NlXj8e' +
        'M2zTgxUPkP14zI/HPLv+x5N2jE3CPhFvibIKhAeI11SZbImyNsRrkspqVv+lfsYXZWY/KxZlr6i3' +
        '1W/K5hBwOQScbIKTjRBQ1EBMiH9GGBUwws9BwEEjDBWJkL6YEG+y8+V3/D18uH3+gq/+O3k/Z5+0' +
        'sD/d1r8Uu3q/5Zf63i7i1pC1k9X77f3299o15Vf94c/m4/b30iVlv2q17+a01lI93t+wvxE/+U3E' +
        'W/4y7/j99n+kHqse/sQd7O5v2O//AgAAAwBQTFRF////AP8A////AAAADAMGBwgJCgsMDQ4PEBES' +
        'ExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElK' +
        'S0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RlZmdoaWprbG1ub3BxcnN0dXZ3eHl6e3x9fn+AgYKD' +
        'hIWGh4iJiouMjY6PkJGSk5SVlpeYmZqbnJ2en6ChoqOkpaanqKmqq6ytrq+wsbKztLW2t7i5uru8' +
        'vb6/wMHCw8TFxsfIycrLzM3Oz9DR0tPU1dbX2Nna29zd3t/g4eLj5OXm5+jp6uvs7e7v8PHy8/T1' +
        '9vf4+fr7/P3+/z6FJQMAAAAGYktHRAD/AP8A/6C9p5MAAAAACXBIWXMAAAsTAAALEwEAmpwYAAAA' +
        'B3RJTUUHNgYeHhI1a8zwtAAACVJJREFUeNrtm3tgVNUdgD/37s3uZnfzkU02IY9AII8kEkgICQ9B' +
        'CIQEiFCIUB5ioTyqUB5FlICitIBYsEpFRNGoWKyPtqC2thZatT4qPhBbW7Fiv9b3f3f27ia7GzYm' +
        'N/tz5jD/3HPPme+ce+65e8+eI6xixYoVK1asWFFRUVFRUVFRUVFRUVFRUVFRsWIV2ZzD+p8T6z8v' +
        'dFp4YmIiEBg1ahRIJ966w4tEa6eLRYp41T0p+NfT6aO2v5gPq/WjE7g+B50P1xWvK16p1Ie+bUv3' +
        'rY/k19v6a10uX6n3g3pCqaOq/y29yO3tUuvsUiW+X6/9O9wepLd7HlK9m54W6/yQ7nZ191G9x6X7' +
        'QO9bJc9h1a91lUuV9b1k0C/V3+7u3mXuXtd93g765Y1g8H3uO9SdqV/P4b0wPfz9EaBvq7833a6+' +
        '6s2d7t7D6l/v/VDqP5V+uQcMb5R5QvXvE8FwX0j6rur3Uvqme5W+X6j/rP9FfHlW7q7eZeoxQ7tX' +
        'Ovf6pC7C6+i/mH/qZ6hP6f+Yc62UeqlQvxzQn6j+jXopb1H9H3V6gP6O3of0R9X/N9+h7pE3rL8S' +
        'Zeqe0Z+iforQO0f9G2XqYfo2eUt1yqH6Q/Rvd5e4/3C4fqi+j7C8W6Vzn04/Wn9Yv6Fv5D1W/a1H' +
        'vGHSgW8766V2v7/928mX7rbyBkmH14N0l+FhV0+7+peG1Y36oYZVDZceorv90h3u9QyvC6vP1U/q' +
        'MlduW12zR96k/0H23Zqu909bL3K7DItlP6V7k95D7w79p4b9Z5V5pC/yMv2X9F56J1/gB/1t+j9k' +
        'f6R36H/D28wXn5d7UPVP9Ldqj6h+I70e5o/mK9ff1PcfHqb/oG/0c/392kP0O3p7q/4DvRbfn/lB' +
        'v0Pfa+7Q4dIP1y/Xl+qX64/mC/W9vD0H6F3t1R9R/SZ6n7pf3rB+bBq+Uj+uWz+kfxBfwFesf6XN' +
        '2D/Xy1y5T7cZ/Vd6mf5p/WPagwf0n2rfC/xO9fBv62Wu3COq/5Nus7kHvF6uW/Zq9f1164e0Wd3V' +
        'y5a9tI1B/Uv9r3qZq5f9uN1m2CwvZzO8Qj/p1crV/9S/0b1wU2qfXubqZe4+N2Gv9jC9R8XzYn6v' +
        'uUfr1v+id8eQ7hX6WfpZeqv2b94B7322/2V9j7xxfb3O3+p1/q4N5e0xrFq110z41Xav+vYct9vM' +
        'XjPh1drf2bH2hAmv2u+9d/sKvc9yL63b514G/eNlXlffX6m9n1d7o8zjZX0U3vW69Z/pHr/D/6hX' +
        'a3+iO2N7t9rX64w8r7nHRJnrFeqpXuc/5T3PZvgTvep/6I/4R/WP+Kss3Uv97cPs1Uap39Vf7o2y' +
        '/jG9UaYfo59if8W+Ur/SPlt/hX66voI/620kI6F48f6E9+Gg61TqF7pP6sddb93xI32S3sMbeX+h' +
        'c2N+aU/A28MbeoGvP7zX3eWqN/Qe3n7D/o6eP9Lve6t2tKv+Vf8Xvd3+mP7T8mP2t4vF8d2F9jG3' +
        '21f4L3pff/8X/J3erf9A76m/o/f1X/BfqYf/pL3qIfeU90/9T/t6W96E7f+h3x1L5oP2jfaFttN3' +
        'iH8g2Bfs+1j9FexT9FfsM/RX/K3+D/R19hZ/h/6KvcZ+m73a/gZ7pX2F/Qr79fb1/h99p/0X/SXe' +
        '1WKF0dZidZf/Kj1eGOMtVhhjeC/Q62P8C3r/I7g7eMjgfsL9c1/gP+83+UeD1+vv2K/ob+r3/Q/q' +
        'F/Tf+Wf8U/rvtFn739F/q1v/+9psNstN2q/oM7TL9G/pf93ebt9L/0bf4b9Qj9UuD/Z9wfex9kv+' +
        'm/Tv62fop+rD9LP1X+tfyF6gD/Mf1fvl/y7/DftAfp8+QH5Q/3n7p/zVfJ/25Z/wF9sX+yL/efsc' +
        'fZ/tL3Uv3K//jrbF32//pf1k/1/Y6yK9P6G19lq9xstXW3usXr7a2rNsL/2o7dfsu2w3+X9vv0T/' +
        'kfYWq16eEGstX2s5zC4Ltfz7tU19N0N/hPauvqXvZt+r7+n7o2Gzfp+hq2GxfK9hm2Gdfp8hY1jN' +
        '/mP6LvtP1F4zYY3hsFjvP2bvsf8d+yXsh7BfsldGef8m1v+S/T+wV9jPsB/FfljssDhmV+xZsWdZ' +
        'qGVl6I9gz4w9M/SM0B8Wv2z0UdiPsGeEvijsnvR3L9s9GeKeEOWeELnHRvpxke4etvV097Btp6vH' +
        'bDvD6ephW9+wve9wfdOW/3CtuXra7Oph1e90tXU9pPvVp9OPNqy9G/W3eNu/bept/7aq22f8tvd2' +
        'eE38t8W+Xaf/lrf+l976n3m1/0mv9i1v/c292p+6015p9WpvxJ+yXfW32s763d3t59Uf9sfaP6x7' +
        'xR/2s/6w70P/Vv1v/W39b/xtN/tb9T/xt/nrfubrfspb/xN//U94a3/CG/nDvPhT/EP+If8Qf7d/' +
        'qHfh/mBvkGeh/jtvX++9t/vXvt57/aFv+1v1h/zB3mDv1f5gX3DIf4D6/hAfdQG+/jB7veX50vM2' +
        'y9tD+F4W3qFveD8I9mXhzW3lDXkvC2/gC/ReeANff+AFet/7XFjWj2pfs3pUv0e2KvaorB4V/ZGs' +
        'ov9NsiqW1R+SrdAfsSz6ItmqWPbD/H/M/NqM/SGL5XlDli0WsizGsqRiyZ4We8b0/Gmxp2V/SOwL' +
        'Zc+IPW3yE2JPiTxm9hNin5S1NuYnZq1t9hNmLzD2gqHHzF5g0tNDz5ieMb3A5MeHHo89LulZsccl' +
        '/YTYY1LWs1LWs2KfkjX8sFgfFnvc5N/P/p2W3mhpD2npWUsfqGUPafkP0mUekO6X3kgqfWd6o/RD' +
        'pjeke+W25S19W8u9UtfyVkuPe2W7lrdZunvcr+V9uTdaep+lx8s+39L9sq2XfZ5s022WbLdtum3T' +
        't5N9m37Spv0f7ZNtmnbSdtJ20nZpnt22eXaT3jB5N92k/S9v4028X/X92m+55fL8/5FbdsttlpdY' +
        'sWLFihUrVqxYsWLFihUrVqxYsWIlSskm4d//44C73L1V3D7gTtdbxeUD7vaBu9wtDk8Xlw+42+sD' +
        'VndxsXi/fK/XH3C3y/t6/QF3u1isWLFi1S9Y/w0w2dOaJv8wggAAACV0RVh0ZGF0ZTpjcmVhdGUA' +
        'MjAyNi0wNi0zMFQwMTozMDoxOCswNTozMFP3A4MAAAAldEVYdGRhdGU6bW9kaWZ5ADIwMjYtMDYt' +
        'MzBUMDE6MzA6MTgrMDU6MzC2bMwcAAAAAElFTkSuQmCC';

    fs.writeFileSync('test_signature.png', Buffer.from(sigBase64, 'base64'));
    console.log('Successfully created test_signature.png');
    console.log('Fixtures generated successfully!');
}

createFixtures().catch(err => {
    console.error('Error generating fixtures:', err);
    process.exit(1);
});
