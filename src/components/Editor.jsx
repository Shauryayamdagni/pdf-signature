import '../utils/polyfills';
import React, { useState, useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, rgb as pdfLibRgb, degrees } from 'pdf-lib';
import confetti from 'canvas-confetti';
import {
    Upload,
    Download,
    Trash2,
    ZoomIn,
    ZoomOut,
    RotateCcw,
    Undo2,
    Redo2,
    ChevronLeft,
    ChevronRight,
    FileText,
    PenTool,
    Settings,
    Info,
    Maximize2,
    Copy,
    Layers,
    Menu,
    X,
    Sliders
} from 'lucide-react';
import SignatureCanvas from './SignatureCanvas';
import { processSignatureImage } from '../utils/imageProcessor';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Set PDF.js worker from local bundled assets
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

// Parse page range input (e.g., "1-3, 5, 7-9")
export function parsePageRange(rangeStr, maxPages) {
    if (!rangeStr || !rangeStr.trim()) return [];
    const pages = new Set();
    const parts = rangeStr.split(',');

    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;

        if (trimmed.includes('-')) {
            const [startStr, endStr] = trimmed.split('-');
            const start = parseInt(startStr, 10);
            const end = parseInt(endStr, 10);
            if (!isNaN(start) && !isNaN(end)) {
                const s = Math.max(1, Math.min(start, end));
                const e = Math.min(maxPages, Math.max(start, end));
                for (let i = s; i <= e; i++) {
                    pages.add(i);
                }
            }
        } else {
            const p = parseInt(trimmed, 10);
            if (!isNaN(p) && p >= 1 && p <= maxPages) {
                pages.add(p);
            }
        }
    }
    return Array.from(pages).sort((a, b) => a - b);
}

export default function Editor() {
    // File uploads
    const [pdfBytes, setPdfBytes] = useState(null);
    const [pdfFileName, setPdfFileName] = useState('');
    const [originalSigSrc, setOriginalSigSrc] = useState(''); // Original uploaded signature base64
    const [processedSigSrc, setProcessedSigSrc] = useState(''); // Filtered signature base64
    const [activeSigName, setActiveSigName] = useState('');

    // PDF.js variables
    const [pdfDoc, setPdfDoc] = useState(null);
    const [totalPages, setTotalPages] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [viewportDims, setViewportDims] = useState({ width: 0, height: 0, originalWidth: 0, originalHeight: 0 });
    const [zoom, setZoom] = useState(1.0);
    const [pdfLoading, setPdfLoading] = useState(false);
    const [pdfError, setPdfError] = useState('');

    // Signature customization filters
    const [threshold, setThreshold] = useState(240);
    const [autoCrop, setAutoCrop] = useState(true);

    // Placed signatures state
    // Placed signature: { id, page, x, y, width, height, rotation, opacity, imageSrc }
    const [signatures, setSignatures] = useState([]);
    const [selectedId, setSelectedId] = useState(null);

    // Undo/Redo history
    const [history, setHistory] = useState([[]]);
    const [historyIndex, setHistoryIndex] = useState(0);

    // UI state
    const [customRangeVal, setCustomRangeVal] = useState('');
    const [activeTab, setActiveTab] = useState('sign'); // 'sign' or 'adjust'
    const [mobileView, setMobileView] = useState('controls'); // 'controls' or 'pdf'
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

    const pdfCanvasRef = useRef(null);
    const pdfContainerRef = useRef(null);
    const fileInputRef = useRef(null);
    const sigInputRef = useRef(null);
    const autoPlacePendingRef = useRef(false);
    const runningRenderTaskRef = useRef(null);

    // Trigger processed signature update when threshold or autocrop adjusts
    useEffect(() => {
        if (!originalSigSrc) return;

        const img = new window.Image();
        img.src = originalSigSrc;
        img.onload = () => {
            const processed = processSignatureImage(img, threshold, autoCrop);
            setProcessedSigSrc(processed);

            // Update existing signature instance sources if one is selected
            if (selectedId) {
                setSignatures((prev) => {
                    const target = prev.find(s => s.id === selectedId);
                    const parentId = target ? (target.parentId || target.id) : selectedId;
                    const next = prev.map((sig) => {
                        if (sig.id === parentId || sig.parentId === parentId) {
                            return { ...sig, imageSrc: processed };
                        }
                        return sig;
                    });
                    pushHistory(next);
                    return next;
                });
            }

            // Auto-place signature on active page upon initial upload
            if (autoPlacePendingRef.current) {
                autoPlacePendingRef.current = false;
                placeSignature(processed);
            }
        };
    }, [originalSigSrc, threshold, autoCrop]);

    // Sync signature coordinates and sizes dynamically when zoom scale adjustments occur
    const prevZoomRef = useRef(zoom);
    useEffect(() => {
        const prevZoom = prevZoomRef.current;
        if (prevZoom !== zoom && signatures.length > 0) {
            const scale = zoom / prevZoom;
            setSignatures((prev) =>
                prev.map((sig) => ({
                    ...sig,
                    x: sig.x * scale,
                    y: sig.y * scale,
                    width: sig.width * scale,
                    height: sig.height * scale,
                }))
            );
        }
        prevZoomRef.current = zoom;
    }, [zoom, signatures.length]);

    // History helpers
    const pushHistory = (newSigs) => {
        const newHistory = history.slice(0, historyIndex + 1);
        newHistory.push(JSON.parse(JSON.stringify(newSigs)));
        setHistory(newHistory);
        setHistoryIndex(newHistory.length - 1);
    };

    const handleUndo = () => {
        if (historyIndex > 0) {
            setHistoryIndex(historyIndex - 1);
            setSignatures(JSON.parse(JSON.stringify(history[historyIndex - 1])));
            setSelectedId(null);
        }
    };

    const handleRedo = () => {
        if (historyIndex < history.length - 1) {
            setHistoryIndex(historyIndex + 1);
            setSignatures(JSON.parse(JSON.stringify(history[historyIndex + 1])));
            setSelectedId(null);
        }
    };

    // Load PDF file
    const handlePdfUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setPdfLoading(true);
        setPdfError('');
        setPdfFileName(file.name);

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const buffer = event.target.result;
                if (!buffer) throw new Error('Empty buffer read');

                // Copy the buffer so it does not get transferred/neutered by PDFJS worker
                const pdfjsData = new Uint8Array(buffer.slice(0));
                const stateData = new Uint8Array(buffer.slice(0));

                setPdfBytes(stateData);

                // Load document through PDF.js
                const loadingTask = pdfjsLib.getDocument({ data: pdfjsData });
                const doc = await loadingTask.promise;
                setPdfDoc(doc);
                setTotalPages(doc.numPages);
                setCurrentPage(1);
                setSignatures([]);
                setHistory([[]]);
                setHistoryIndex(0);
                setSelectedId(null);

                // Auto zoom adjustment on load for mobile viewports
                const firstPage = await doc.getPage(1);
                const unscaledViewport = firstPage.getViewport({ scale: 1.0 });
                const originalWidth = unscaledViewport.width;
                if (window.innerWidth < 1024) {
                    const padding = window.innerWidth < 640 ? 32 : 64;
                    const calculatedZoom = Math.min(1.0, (window.innerWidth - padding) / originalWidth);
                    setZoom(Math.max(0.3, calculatedZoom));
                    setMobileView('pdf'); // Auto switch to PDF view once loaded
                } else {
                    setZoom(1.0);
                }
            } catch (err) {
                console.error(err);
                setPdfError('Failed to load PDF. Check if the file is corrupted.');
            } finally {
                setPdfLoading(false);
            }
        };
        reader.readAsArrayBuffer(file);
    };

    // Load Signature Image
    const handleSignatureUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setActiveSigName(file.name);
        const reader = new FileReader();
        reader.onload = (event) => {
            setOriginalSigSrc(event.target.result);
            autoPlacePendingRef.current = true;
            setActiveTab('adjust');
        };
        reader.readAsDataURL(file);
    };

    // Render current PDF page
    useEffect(() => {
        if (!pdfDoc || !pdfCanvasRef.current) return;

        let active = true;

        const renderPage = async () => {
            try {
                // Cancel active renderer tasks if any are currently executing
                if (runningRenderTaskRef.current) {
                    runningRenderTaskRef.current.cancel();
                    runningRenderTaskRef.current = null;
                }

                const page = await pdfDoc.getPage(currentPage);

                // Match base scale (1.0)
                const unscaledViewport = page.getViewport({ scale: 1.0 });
                const originalWidth = unscaledViewport.width;
                const originalHeight = unscaledViewport.height;

                // Apply zoom scale
                const viewport = page.getViewport({ scale: zoom });

                if (!active) return;

                const canvas = pdfCanvasRef.current;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;

                // Set high density backing store
                const dpr = window.devicePixelRatio || 1;
                canvas.width = viewport.width * dpr;
                canvas.height = viewport.height * dpr;

                // Scale client view using CSS
                canvas.style.width = `${viewport.width}px`;
                canvas.style.height = `${viewport.height}px`;

                ctx.scale(dpr, dpr);

                const renderContext = {
                    canvasContext: ctx,
                    viewport: viewport,
                };

                const renderTask = page.render(renderContext);
                runningRenderTaskRef.current = renderTask;

                await renderTask.promise;

                if (active) {
                    setViewportDims({
                        width: viewport.width,
                        height: viewport.height,
                        originalWidth,
                        originalHeight,
                    });
                }
            } catch (err) {
                if (err && err.name === 'RenderingCancelledException') {
                    // Ignore standard rendering cancellation exceptions
                    return;
                }
                console.error("Error rendering page:", err);
            }
        };

        renderPage();

        return () => {
            active = false;
            if (runningRenderTaskRef.current) {
                runningRenderTaskRef.current.cancel();
            }
        };
    }, [pdfDoc, currentPage, zoom]);

    // Place signature on current page
    const placeSignature = (customSrc = null) => {
        const srcToUse = (customSrc && typeof customSrc === 'string') ? customSrc : processedSigSrc;
        if (!srcToUse) return;

        // Use default dimensions
        const initialWidth = 150;
        const initialHeight = 70;

        // Center relative to current visible scrolled viewport, defaulting to design canvas center
        let xCoord = (viewportDims.width - initialWidth) / 2;
        let yCoord = (viewportDims.height - initialHeight) / 2;

        if (pdfContainerRef.current) {
            const containerEl = pdfContainerRef.current;
            const parentEl = containerEl.parentElement;
            if (parentEl) {
                const containerRect = parentEl.getBoundingClientRect();
                const canvasRect = containerEl.getBoundingClientRect();
                const screenCenterX = containerRect.left + containerRect.width / 2;
                const screenCenterY = containerRect.top + containerRect.height / 2;
                xCoord = screenCenterX - canvasRect.left - initialWidth / 2;
                yCoord = screenCenterY - canvasRect.top - initialHeight / 2;
            }
        }

        // Clamp to prevent placing signature off-canvas
        xCoord = Math.max(0, Math.min(viewportDims.width - initialWidth, xCoord));
        yCoord = Math.max(0, Math.min(viewportDims.height - initialHeight, yCoord));

        const newSig = {
            id: `sig_${Date.now()}`,
            page: currentPage,
            x: xCoord,
            y: yCoord,
            width: initialWidth,
            height: initialHeight,
            rotation: 0,
            opacity: 1.0,
            imageSrc: srcToUse,
        };

        const next = [...signatures, newSig];
        setSignatures(next);
        setSelectedId(newSig.id);
        pushHistory(next);
    };

    // Change signature layout properties
    const getFamilyIds = (id) => {
        const target = signatures.find(s => s.id === id);
        if (!target) return [id];
        const parentId = target.parentId || target.id;
        return signatures
            .filter(s => s.id === parentId || s.parentId === parentId)
            .map(s => s.id);
    };

    const updateSignatureProperty = (id, property, value) => {
        const familyIds = getFamilyIds(id);
        const next = signatures.map((sig) => {
            if (familyIds.includes(sig.id)) {
                if (property === 'x' || property === 'y') {
                    if (sig.id === id) {
                        return { ...sig, [property]: value };
                    }
                    return sig;
                }
                return { ...sig, [property]: value };
            }
            return sig;
        });
        setSignatures(next);
        pushHistory(next);
    };

    const handleSignatureTransform = (id, newAttrs) => {
        const familyIds = getFamilyIds(id);
        const next = signatures.map((sig) => {
            if (familyIds.includes(sig.id)) {
                if (sig.id === id) {
                    return {
                        ...sig,
                        x: newAttrs.x,
                        y: newAttrs.y,
                        width: newAttrs.width,
                        height: newAttrs.height,
                        rotation: newAttrs.rotation,
                    };
                }
                return {
                    ...sig,
                    width: newAttrs.width,
                    height: newAttrs.height,
                    rotation: newAttrs.rotation,
                };
            }
            return sig;
        });
        setSignatures(next);
        pushHistory(next);
    };

    // Delete placed signature element
    const deleteSignature = (id) => {
        const next = signatures.filter((sig) => sig.id !== id);
        setSignatures(next);
        setSelectedId(null);
        pushHistory(next);
    };

    // Clone active signature to custom page range
    const cloneToPages = (rangeStr) => {
        const active = signatures.find(s => s.id === selectedId);
        if (!active) return;

        const targetPages = parsePageRange(rangeStr, totalPages);
        if (targetPages.length === 0) return;

        // Remove duplicates already on targets
        let nextSigs = [...signatures];

        targetPages.forEach((pageNum) => {
            // Don't duplicate on same page
            if (pageNum === active.page) return;

            const clone = {
                ...active,
                id: `sig_${Date.now()}_clone_${pageNum}`,
                parentId: active.id,
                page: pageNum
            };

            nextSigs.push(clone);
        });

        setSignatures(nextSigs);
        pushHistory(nextSigs);
        setCustomRangeVal('');

        // Celebration feedback
        confetti({
            particleCount: 80,
            spread: 60,
            origin: { y: 0.8 },
            colors: ['#0075de', '#d6b6f6', '#1aae39']
        });
    };

    // Compile and export signed PDF using pdf-lib
    const handleExportPdf = async () => {
        if (!pdfBytes || signatures.length === 0) return;

        try {
            setPdfLoading(true);

            const pdfDocInstance = await PDFDocument.load(pdfBytes.slice(0));
            const docPages = pdfDocInstance.getPages();

            // Embed each signature image inside matching pages
            for (const sig of signatures) {
                const pageIdx = sig.page - 1;
                if (pageIdx < 0 || pageIdx >= docPages.length) continue;

                const targetPage = docPages[pageIdx];
                const pageOrgWidth = targetPage.getWidth();
                const pageOrgHeight = targetPage.getHeight();

                // Calculate scaling ratio
                // Coordinate ratio = original PDF page dimension / Canvas stage layout dimension (at zoom scale)
                // Since we know the absolute stage layout values are matched in viewportDims for the current zoom
                // but wait! Different zoom levels might be selected. The signature coords are saved matching the zoom level
                // at which they reside, but wait, the signatures state contains Konva canvas coordinates.
                // Konva canvas is scaled with viewportDims.width / viewportDims.height.
                // Let's compute scale ratio relative to viewportDims when page is rendered.
                // Wait, if zoom was changed, signature coordinates scaled in Javascript? Let's check:
                // When we update the zoom, do signature positions auto-scale?
                // Actually, we must scale the signature positions if viewport width/height change!
                // Let's make sure that signatures scale dynamically with zoom!
                // To do this, we can store signature coordinates in relative percentages (0 to 1) instead of pixels,
                // OR we can scale coordinates when zoom updates.
                // Percentage is extremely clean!
                // Let's do pixel coords relative to 100% zoom (scale 1.0) and render them scaled based on current zoom!
                // Wait! In `SignatureCanvas`, we pass `width={viewportDims.width}` and `height={viewportDims.height}`.
                // The signature items are saved directly in actual displayed canvas pixels.
                // When zoom changes, we want the signature's (x, y, width, height) to scale visual-only, OR we scale the state variable.
                // Let's write an effect that scales signature coordinates when `zoom` changes! That is extremely clean and preserves coordinate integers.
                // Even simpler: The ratio is: `pageOrgWidth / viewportDims.originalWidth` (which is the width at scale 1.0).
                // Let's compute:
                // `ratio = pageOrgWidth / (viewportDims.width / zoom)`. This is equal to: `(pageOrgWidth / viewportDims.width) * zoom`.
                // Let's rewrite it:
                // The display size of canvas is `viewportDims.width` and `viewportDims.height` (at zoom scale).
                // The original PDF size is `pageOrgWidth` and `pageOrgHeight`.
                // So the ratio is exactly `pageOrgWidth / viewportDims.width`!
                // This is mathematically correct: `original_coord = canvas_coord * (original_dim / canvas_dim)`.
                // Let's verify:
                // In Konva: signature coordinates are `sig.x`, `sig.y`, `sig.width`, `sig.height` (in pixels on the canvas at target zoom).
                // The scaled ratio for this page: `xRatio = pageOrgWidth / viewportDims.width` (if this page is current: wait, what if the page is NOT current?)
                // Ah! If page is NOT current, we don't have the active `viewportDims.width` for that specific page, BUT we can calculate it:
                // Page viewports from `pdfjs-dist` have fixed aspects!
                // Let's calculate: the ratio is:
                // `xRatio = pageOrgWidth / (viewportDimOfPageAtScale1 * zoom)` = `1 / zoom`!
                // Indeed! Since the PDF coordinates are independent of zoom, the display pixels size is simply:
                // `canvas_dim = pdf_dim_in_points * zoom`.
                // Therefore, `ratio = pdf_dim_in_points / canvas_dim = 1 / zoom`.
                // Wow! This is incredibly simple and elegant! The ratio for converting displayed pixels (at current zoom) back to PDF points is simply `1 / zoom`!
                // Let's verify if that's true:
                // Yes, because `canvas_dim = pdf_dim * zoom`, so `canvas_dim / zoom = pdf_dim`. Thus, `ratio` is indeed `1 / zoom`.
                // Let's double check if there are any rotation adjustments needed.
                // Original Konva coordinates scaled to PDF points:
                // - `pdfW = sig.width / zoom`
                // - `pdfH = sig.height / zoom`
                // Rotated Bottom-Left corner in Canvas coordinates:
                // - `rad = sig.rotation * Math.PI / 180`
                // - `canvasBL_x = sig.x - sig.height * Math.sin(rad)`
                // - `canvasBL_y = sig.y + sig.height * Math.cos(rad)`
                // Mapped to PDF points:
                // - `pdfX = canvasBL_x / zoom`
                // - `pdfY = (viewportDims.height - canvasBL_y) / zoom` = `(pdfPageHeight * zoom - canvasBL_y) / zoom` = `pdfPageHeight - (canvasBL_y / zoom)`.
                // Let's write this down:
                // `pdfX = (sig.x - sig.height * Math.sin(rad)) / zoom`
                // `pdfY = pageOrgHeight - (sig.y + sig.height * Math.cos(rad)) / zoom`
                // This is gorgeous and works for any zoom, any page, and any rotation!

                // Let's load the signature PNG bytes into pdf-lib
                const pngImage = await pdfDocInstance.embedPng(sig.imageSrc);

                const rad = (sig.rotation * Math.PI) / 180;
                const pdfX = (sig.x - sig.height * Math.sin(rad)) / zoom;
                const pdfY = pageOrgHeight - (sig.y + sig.height * Math.cos(rad)) / zoom;
                const pdfW = sig.width / zoom;
                const pdfH = sig.height / zoom;

                targetPage.drawImage(pngImage, {
                    x: pdfX,
                    y: pdfY,
                    width: pdfW,
                    height: pdfH,
                    opacity: sig.opacity || 1.0,
                    rotate: degrees(-sig.rotation), // pdf-lib rotates counter-clockwise
                });
            }

            const mergedPdfBytes = await pdfDocInstance.save();

            // Download file to browser
            const blob = new Blob([mergedPdfBytes], { type: 'application/pdf' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = pdfFileName.replace('.pdf', '_signed.pdf') || 'signed_document.pdf';
            document.body.appendChild(link);
            link.click();

            // Defer cleanup to give browser download engine ample time to fetch the local blob
            setTimeout(() => {
                document.body.removeChild(link);
                URL.revokeObjectURL(link.href);
            }, 250);

            // Celebration
            confetti({
                particleCount: 150,
                spread: 80,
                origin: { y: 0.6 },
                colors: ['#0075de', '#d6b6f6', '#ff64c8', '#1aae39']
            });

        } catch (err) {
            console.error('Error generating PDF:', err);
            alert('Failed to generate PDF. Make sure your signature is correctly uploaded.');
        } finally {
            setPdfLoading(false);
        }
    };

    // Keyboard handlers for Delete
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (selectedId && (e.key === 'Delete' || e.key === 'Backspace')) {
                deleteSignature(selectedId);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedId, signatures]);

    // Watch for page size and update zoom elements matching margins dynamically
    const selectPrevPage = () => {
        if (currentPage > 1) {
            setCurrentPage(currentPage - 1);
            setSelectedId(null);
        }
    };

    const selectNextPage = () => {
        if (currentPage < totalPages) {
            setCurrentPage(currentPage + 1);
            setSelectedId(null);
        }
    };

    // Check if active page is signed
    const isPageSigned = (pageNo) => signatures.some((s) => s.page === pageNo);

    // Helper constants for signature replication/cloning
    const activeIdForClone = selectedId || (signatures.length > 0 ? signatures[0].id : null);
    const activeSigForClone = signatures.find(s => s.id === activeIdForClone);
    const isClonedAll = activeIdForClone && totalPages > 1 && signatures.some(s => s.parentId === activeIdForClone);

    // Return the main DOM
    return (
        <div className="flex flex-col h-dvh bg-canvas-soft text-ink font-sans selection:bg-accent-sky/30 overflow-hidden">

            {/* ─── Top Header/Navigation ─── */}
            <header className="sticky top-0 z-50 flex items-center justify-between px-6 py-3 bg-canvas border-b border-hairline shadow-sm">
                <div className="flex items-center space-x-3">
                    <a href="/" className="flex items-center space-x-3 hover:opacity-90 transition">
                        <img src="/favicon.svg" alt="SignPDF Logo" className="w-8 h-8 object-contain" />
                        <div>
                            <h1 className="text-base font-semibold tracking-tight text-ink text-[15px]">SignPDF</h1>
                            <p className="text-[10px] text-ink-faint leading-none">onlinesignpdf.com</p>
                        </div>
                    </a>
                </div>

                {/* Primary Header Navigation Links */}
                <nav className="hidden md:flex items-center space-x-6 text-xs sm:text-sm font-semibold text-ink-secondary">
                    <a href="/" className="hover:text-primary transition text-primary">Home</a>
                    <a href="/about" className="hover:text-primary transition">About Us</a>
                    <a href="/contact" className="hover:text-primary transition">Contact Us</a>
                    <a href="/privacy" className="hover:text-primary transition">Privacy Policy</a>
                    <a href="/terms" className="hover:text-primary transition">Terms</a>
                </nav>

                {/* Selected PDF display title */}
                {pdfDoc && (
                    <div className="hidden md:flex items-center space-x-2 text-sm text-ink-secondary py-1 px-3 bg-canvas-soft rounded-md border border-hairline max-w-xs truncate">
                        <FileText size={16} className="text-primary flex-shrink-0" />
                        <span className="truncate font-medium">{pdfFileName}</span>
                        <span className="text-xs text-ink-faint">({totalPages} pages)</span>
                    </div>
                )}

                {/* Action Header Items */}
                <div className="flex items-center space-x-2">
                    {pdfBytes && signatures.length > 0 && (
                        <button
                            onClick={handleExportPdf}
                            disabled={pdfLoading}
                            className="flex items-center space-x-2 bg-primary hover:bg-primary-active active:scale-95 text-canvas text-sm font-medium py-1.5 px-4 rounded-full transition shadow-sm disabled:opacity-50"
                        >
                            <Download size={15} />
                            <span>{pdfLoading ? 'Building...' : 'Export PDF'}</span>
                        </button>
                    )}

                    {!pdfDoc && (
                        <div className="text-xs text-ink-muted flex items-center space-x-1.5">
                            <Info size={14} className="text-accent-sky" />
                            <span>Upload PDF to start signing</span>
                        </div>
                    )}

                    {/* Hamburger Menu Toggle Button (Visible on mobile viewports only) */}
                    <button
                        onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                        className="md:hidden p-1.5 text-ink-secondary hover:bg-canvas-soft rounded-md transition focus:outline-none"
                        aria-label="Toggle Navigation Menu"
                    >
                        {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
                    </button>
                </div>
            </header>

            {/* Mobile collapsible navigation dropdown panel */}
            {mobileMenuOpen && (
                <div className="md:hidden border-b border-hairline bg-canvas flex flex-col px-6 py-4 space-y-3 z-40 shrink-0">
                    <a
                        href="/"
                        className="text-xs font-semibold text-primary hover:text-primary-active py-1.5 border-b border-hairline/40 transition"
                        onClick={() => setMobileMenuOpen(false)}
                    >
                        Home
                    </a>
                    <a
                        href="/about"
                        className="text-xs font-semibold text-ink-secondary hover:text-primary py-1.5 border-b border-hairline/40 transition"
                        onClick={() => setMobileMenuOpen(false)}
                    >
                        About Us
                    </a>
                    <a
                        href="/contact"
                        className="text-xs font-semibold text-ink-secondary hover:text-primary py-1.5 border-b border-hairline/40 transition"
                        onClick={() => setMobileMenuOpen(false)}
                    >
                        Contact Us
                    </a>
                    <a
                        href="/privacy"
                        className="text-xs font-semibold text-ink-secondary hover:text-primary py-1.5 border-b border-hairline/40 transition"
                        onClick={() => setMobileMenuOpen(false)}
                    >
                        Privacy Policy
                    </a>
                    <a
                        href="/terms"
                        className="text-xs font-semibold text-ink-secondary hover:text-primary py-1.5 transition"
                        onClick={() => setMobileMenuOpen(false)}
                    >
                        Terms & Conditions
                    </a>
                </div>
            )}

            {/* Mobile Backdrop Overlay for Bottom Sheet */}
            {pdfDoc && mobileSheetOpen && (
                <div
                    className="lg:hidden fixed inset-0 bg-ink/20 backdrop-blur-[1px] z-40 transition-opacity"
                    onClick={() => setMobileSheetOpen(false)}
                />
            )}

            {/* ─── Workspace Layout ─── */}
            <div className="flex flex-1 flex-col lg:flex-row overflow-hidden min-h-0">

                {/* Left Sidebar - Control Panel */}
                <aside className={`bg-canvas min-h-0 transition-transform duration-300 flex-col overflow-y-auto lg:overflow-y-visible
                    ${pdfDoc
                        ? `fixed inset-x-0 bottom-0 z-50 h-[70vh] w-full rounded-t-2xl border-t border-hairline shadow-2xl ${mobileSheetOpen ? 'translate-y-0' : 'translate-y-full'} lg:static lg:h-auto lg:w-80 lg:rounded-none lg:border-r lg:border-t-0 lg:shadow-none lg:z-auto lg:translate-y-0 lg:flex`
                        : `hidden lg:flex lg:w-80 lg:border-r lg:border-hairline`
                    }
                `}>

                    {/* Mobile Drawer Drag Handle Indicator */}
                    {pdfDoc && (
                        <div
                            className="lg:hidden w-full flex flex-col items-center py-2.5 bg-canvas shrink-0 rounded-t-2xl select-none cursor-pointer border-b border-hairline/35"
                            onClick={() => setMobileSheetOpen(false)}
                        >
                            <div className="w-10 h-1 bg-ink-muted/30 rounded-full" />
                            <span className="text-[10px] text-ink-muted font-semibold mt-1">Tap to close settings</span>
                        </div>
                    )}

                    {/* File Uploading Hub */}
                    <div className="p-3 border-b border-hairline space-y-3">
                        <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted mb-1.5">
                                1. Upload PDF
                            </label>

                            <input
                                type="file"
                                ref={fileInputRef}
                                onChange={handlePdfUpload}
                                accept=".pdf"
                                className="hidden"
                            />

                            {pdfDoc ? (
                                <div className="flex items-center justify-between p-2 bg-canvas-soft rounded-md border border-hairline">
                                    <div className="flex items-center space-x-2 truncate min-w-0">
                                        <FileText size={15} className="text-primary flex-shrink-0" />
                                        <span className="text-xs font-medium truncate text-ink-secondary">{pdfFileName}</span>
                                    </div>
                                    <button
                                        onClick={() => fileInputRef.current?.click()}
                                        className="text-xxs text-primary hover:underline font-semibold flex-shrink-0 ml-2"
                                    >
                                        Change
                                    </button>
                                </div>
                            ) : (
                                <button
                                    onClick={() => fileInputRef.current?.click()}
                                    className="w-full flex flex-col items-center justify-center p-4 border border-dashed border-ink-faint hover:border-primary hover:bg-canvas-soft rounded-lg transition"
                                >
                                    <Upload size={20} className="text-ink-muted mb-1" />
                                    <span className="text-xs font-medium text-ink-secondary">Select PDF File</span>
                                    <span className="text-xxs text-ink-faint mt-0.5">Max 50MB</span>
                                </button>
                            )}
                        </div>

                        <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted mb-1.5">
                                2. Signature Image
                            </label>

                            <input
                                type="file"
                                ref={sigInputRef}
                                onChange={handleSignatureUpload}
                                accept="image/png, image/jpeg, image/jpg"
                                className="hidden"
                            />

                            {originalSigSrc ? (
                                <div className="flex items-center justify-between p-2 bg-canvas-soft rounded-md border border-hairline">
                                    <div className="flex items-center space-x-2 truncate min-w-0">
                                        <PenTool size={15} className="text-primary flex-shrink-0" />
                                        <span className="text-xs font-medium truncate text-ink-secondary">{activeSigName || 'Signature'}</span>
                                    </div>
                                    <button
                                        onClick={() => sigInputRef.current?.click()}
                                        className="text-xxs text-primary hover:underline font-semibold flex-shrink-0 ml-2"
                                    >
                                        Change
                                    </button>
                                </div>
                            ) : (
                                <button
                                    onClick={() => sigInputRef.current?.click()}
                                    className="w-full flex flex-col items-center justify-center p-4 border border-dashed border-ink-faint hover:border-primary hover:bg-canvas-soft rounded-lg transition"
                                >
                                    <PenTool size={20} className="text-ink-muted mb-1" />
                                    <span className="text-xs font-medium text-ink-secondary">Upload Signature</span>
                                    <span className="text-xxs text-ink-faint mt-0.5">PNG/JPEG (white bg)</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Signature Configuration and Actions Tabs */}
                    {originalSigSrc && (
                        <div className="flex-1 flex flex-col lg:overflow-y-auto">

                            {/* Tab Selector */}
                            <div className="flex border-b border-hairline bg-canvas-soft p-1">
                                <button
                                    onClick={() => setActiveTab('adjust')}
                                    className={`flex-1 text-xs font-medium py-1.5 rounded-sm transition ${activeTab === 'adjust'
                                        ? 'bg-canvas text-ink shadow-sm'
                                        : 'text-ink-muted hover:text-ink'
                                        }`}
                                >
                                    Filter Signature
                                </button>
                                <button
                                    onClick={() => setActiveTab('sign')}
                                    className={`flex-1 text-xs font-medium py-1.5 rounded-sm transition ${activeTab === 'sign'
                                        ? 'bg-canvas text-ink shadow-sm'
                                        : 'text-ink-muted hover:text-ink'
                                        }`}
                                >
                                    Positioning Tools
                                </button>
                            </div>

                            {/* TAB CONTENT: Filters & Adjustments */}
                            {activeTab === 'adjust' && (
                                <div className="p-4 space-y-4">
                                    <div>
                                        <h3 className="text-sm font-semibold text-ink-secondary mb-1">Background Removal</h3>
                                        <p className="text-xs text-ink-muted mb-3 leading-normal">
                                            Convert near-white background pixels of the signature into transparency in real-time.
                                        </p>

                                        <div className="space-y-1.5">
                                            <div className="flex justify-between text-xs font-medium text-ink-secondary">
                                                <span>Threshold Value</span>
                                                <span className="font-mono bg-canvas-soft px-1.5 py-0.5 rounded border border-hairline">
                                                    {threshold} / 255
                                                </span>
                                            </div>
                                            <input
                                                type="range"
                                                min="50"
                                                max="255"
                                                value={threshold}
                                                onChange={(e) => setThreshold(Number(e.target.value))}
                                                className="w-full accent-primary cursor-ew-resize"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between py-2 border-t border-b border-hairline">
                                        <span className="text-sm font-semibold text-ink-secondary">Auto Crop Margins</span>
                                        <button
                                            onClick={() => setAutoCrop(!autoCrop)}
                                            className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${autoCrop ? 'bg-primary' : 'bg-ink-faint'
                                                }`}
                                        >
                                            <span
                                                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-canvas shadow-sm ring-0 transition duration-200 ease-in-out ${autoCrop ? 'translate-x-5' : 'translate-x-0'
                                                    }`}
                                            />
                                        </button>
                                    </div>

                                    {/* Visual Preview */}
                                    <div className="space-y-2">
                                        <span className="block text-xs font-semibold text-ink-muted uppercase tracking-wider">
                                            Signature Transparency Preview
                                        </span>
                                        <div className="aspect-video bg-[radial-gradient(#e6e6e6_1px,transparent_1px)] [background-size:12px_12px] bg-canvas-soft border border-hairline rounded-lg flex items-center justify-center p-3 overflow-hidden shadow-inner">
                                            {processedSigSrc ? (
                                                <div className="relative group">
                                                    <img
                                                        src={processedSigSrc}
                                                        alt="Processed preview"
                                                        className="max-h-24 max-w-full object-contain filter drop-shadow-sm transition"
                                                    />
                                                </div>
                                            ) : (
                                                <div className="text-xs text-ink-faint">Generating preview...</div>
                                            )}
                                        </div>
                                    </div>

                                    {pdfDoc && (
                                        <button
                                            onClick={placeSignature}
                                            className="w-full flex items-center justify-center space-x-2 bg-primary hover:bg-primary-active active:scale-95 text-canvas text-sm font-semibold py-2 px-4 rounded-md shadow-sm transition"
                                        >
                                            <PenTool size={16} />
                                            <span>Place on Active Page</span>
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* TAB CONTENT: Positioning Details & Cloning Options */}
                            {activeTab === 'sign' && (
                                <div className="p-4 space-y-4 flex-1">

                                    {/* Selected Signature Settings */}
                                    {selectedId ? (
                                        (() => {
                                            const activeSig = signatures.find(s => s.id === selectedId);
                                            if (!activeSig) return null;
                                            return (
                                                <div className="space-y-4">
                                                    <div className="flex items-center justify-between pb-2 border-b border-hairline">
                                                        <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                                                            Signature properties
                                                        </span>
                                                        <button
                                                            onClick={() => deleteSignature(selectedId)}
                                                            className="text-accent-orange hover:text-accent-orange-deep flex items-center space-x-1 py-1 px-2 rounded hover:bg-canvas-soft transition text-xs font-medium"
                                                        >
                                                            <Trash2 size={13} />
                                                            <span>Remove</span>
                                                        </button>
                                                    </div>

                                                    {/* Opacity Adjustment */}
                                                    <div className="space-y-1.5">
                                                        <div className="flex justify-between text-xs font-medium text-ink-secondary">
                                                            <span>Opacity</span>
                                                            <span>{Math.round((activeSig.opacity || 1) * 100)}%</span>
                                                        </div>
                                                        <input
                                                            type="range"
                                                            min="0.1"
                                                            max="1.0"
                                                            step="0.05"
                                                            value={activeSig.opacity || 1}
                                                            onChange={(e) => updateSignatureProperty(selectedId, 'opacity', Number(e.target.value))}
                                                            className="w-full accent-primary cursor-ew-resize"
                                                        />
                                                    </div>

                                                    {/* Manual Rotation Slider */}
                                                    <div className="space-y-1.5">
                                                        <div className="flex justify-between text-xs font-medium text-ink-secondary">
                                                            <span>Rotation Angle</span>
                                                            <span>{Math.round(activeSig.rotation || 0)}°</span>
                                                        </div>
                                                        <input
                                                            type="range"
                                                            min="0"
                                                            max="360"
                                                            value={Math.round(activeSig.rotation || 0)}
                                                            onChange={(e) => updateSignatureProperty(selectedId, 'rotation', Number(e.target.value))}
                                                            className="w-full accent-primary cursor-ew-resize"
                                                        />
                                                        <div className="flex justify-end">
                                                            <button
                                                                onClick={() => updateSignatureProperty(selectedId, 'rotation', 0)}
                                                                className="text-xxs text-primary flex items-center space-x-1 hover:underline"
                                                            >
                                                                <RotateCcw size={10} />
                                                                <span>Reset degree</span>
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {/* Clone to Range tools */}
                                                    <div className="pt-3 border-t border-hairline space-y-3">
                                                        <div>
                                                            <label className="flex items-center space-x-1.5 text-sm font-semibold text-ink-secondary mb-1">
                                                                <Layers size={14} className="text-accent-teal" />
                                                                <span>Clone to Page Range</span>
                                                            </label>
                                                            <p className="text-xxs text-ink-muted leading-normal mb-2">
                                                                Copy this signature to other pages at the exact same location. E.g. <code className="bg-canvas-soft px-1 rounded">1-3,5</code>
                                                            </p>

                                                            <div className="flex space-x-1.5">
                                                                <input
                                                                    type="text"
                                                                    placeholder="e.g. 1-3, 5"
                                                                    value={customRangeVal}
                                                                    onChange={(e) => setCustomRangeVal(e.target.value)}
                                                                    className="flex-1 text-xs px-2.5 py-1.5 border border-hairline rounded bg-canvas focus:outline-none focus:border-primary text-ink"
                                                                />
                                                                <button
                                                                    onClick={() => cloneToPages(customRangeVal)}
                                                                    disabled={!customRangeVal.trim()}
                                                                    className="bg-primary hover:bg-primary-active text-canvas text-xs font-semibold py-1.5 px-3 rounded shadow-sm disabled:opacity-50 transition active:scale-95"
                                                                >
                                                                    Clone
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {/* Batch Copy Options */}
                                                        <div className="grid grid-cols-2 gap-2 mt-2">
                                                            <button
                                                                onClick={() => cloneToPages(`1-${totalPages}`)}
                                                                className="bg-canvas border border-hairline hover:bg-canvas-soft text-ink-secondary text-xxs font-medium py-1.5 px-2 rounded transition flex items-center justify-center space-x-1"
                                                            >
                                                                <Copy size={11} className="text-ink-muted" />
                                                                <span>Clone to All Pages</span>
                                                            </button>

                                                            {totalPages > 1 && (
                                                                <button
                                                                    onClick={() => {
                                                                        // Make range string for odd/even
                                                                        const pageArray = Array.from({ length: totalPages }, (_, i) => i + 1);

                                                                        // Let's copy to odd pages
                                                                        const oddPages = pageArray.filter(p => p % 2 !== 0).join(',');
                                                                        cloneToPages(oddPages);
                                                                    }}
                                                                    className="bg-canvas border border-hairline hover:bg-canvas-soft text-ink-secondary text-xxs font-medium py-1.5 px-2 rounded transition flex items-center justify-center space-x-1"
                                                                >
                                                                    <Layers size={11} className="text-ink-muted" />
                                                                    <span>Clone to Odd Pages</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })()
                                    ) : (
                                        <div className="flex flex-col items-center justify-center text-center p-8 bg-canvas-soft rounded-lg border border-dashed border-hairline py-12">
                                            <Settings size={28} className="text-ink-faint mb-2" />
                                            <span className="text-xs font-medium text-ink-secondary">No Signature Selected</span>
                                            <p className="text-xxs text-ink-faint mt-1 max-w-[180px] leading-normal">
                                                Click on an placed signature in the workspace page to adjust parameters.
                                            </p>
                                        </div>
                                    )}

                                    {/* Placed coordinates inventory checklist */}
                                    {signatures.length > 0 && (
                                        <div className="pt-4 border-t border-hairline mt-auto">
                                            <span className="block text-xs font-semibold text-ink-muted uppercase tracking-wider mb-2">
                                                Placed instances ({signatures.length})
                                            </span>
                                            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                                                {signatures.map((sig, idx) => (
                                                    <div
                                                        key={sig.id}
                                                        onClick={() => setSelectedId(sig.id)}
                                                        className={`flex items-center justify-between p-2 rounded-md border text-xs transition cursor-pointer ${sig.id === selectedId
                                                            ? 'bg-primary/5 border-primary text-primary'
                                                            : 'bg-canvas border-hairline text-ink-secondary hover:bg-canvas-soft'
                                                            }`}
                                                    >
                                                        <div className="flex items-center space-x-2">
                                                            <PenTool size={12} className="text-ink-muted" />
                                                            <span className="font-medium">Instance #{idx + 1}</span>
                                                            <span className="text-xxs bg-canvas-soft px-1 border border-hairline rounded text-ink-muted">
                                                                Page {sig.page}
                                                            </span>
                                                        </div>
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                deleteSignature(sig.id);
                                                            }}
                                                            className="text-ink-muted hover:text-accent-orange p-0.5 rounded transition"
                                                        >
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                </div>
                            )}

                        </div>
                    )}

                    {/* Simple Info Footer */}
                    {!originalSigSrc && (
                        <div className="p-4 border-t border-hairline mt-auto bg-canvas-soft">
                            <div className="flex space-x-2.5">
                                <Info size={18} className="text-accent-sky flex-shrink-0 mt-0.5" />
                                <div className="text-xxs text-ink-muted leading-normal">
                                    <strong>Digital Signatures:</strong> All calculations, images, and PDF processes operate locally in your browser. Pixel coordinates map to PDF vector points during exporter operations.
                                </div>
                            </div>
                        </div>
                    )}

                </aside>

                {/* ─── Center Viewport Workspace ─── */}
                <main className="flex-1 flex-col min-w-0 bg-canvas-soft min-h-0 relative flex">

                    {/* Main Action Toolbars (Acrobat-like) */}
                    <div className="flex items-center justify-between bg-canvas px-4 py-2 border-b border-hairline shadow-sm shrink-0">

                        {/* Page navigation */}
                        <div className="flex items-center space-x-1">
                            <button
                                onClick={selectPrevPage}
                                disabled={!pdfDoc || currentPage <= 1}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas-soft active:scale-90 transition disabled:opacity-40"
                                title="Previous Page"
                            >
                                <ChevronLeft size={18} />
                            </button>

                            <div className="flex items-center space-x-1.5 text-xs text-ink-secondary font-medium">
                                <span className="font-semibold">{pdfDoc ? currentPage : 0}</span>
                                <span className="text-ink-faint">/</span>
                                <span className="text-ink-muted">{totalPages}</span>
                            </div>

                            <button
                                onClick={selectNextPage}
                                disabled={!pdfDoc || currentPage >= totalPages}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas-soft active:scale-90 transition disabled:opacity-40"
                                title="Next Page"
                            >
                                <ChevronRight size={18} />
                            </button>

                            {signatures.length > 0 && (
                                <div className="h-4 w-px bg-hairline mx-2 hidden sm:block" />
                            )}

                            {/* Status pills about signed instances */}
                            {isPageSigned(currentPage) && (
                                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-xxs font-medium bg-accent-green/10 text-accent-green border border-accent-green/20">
                                    Page signed
                                </span>
                            )}
                        </div>

                        {/* Canvas Zoom items */}
                        <div className="flex items-center space-x-1">
                            <button
                                onClick={() => setZoom(Math.max(0.3, zoom - 0.1))}
                                disabled={!pdfDoc}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas-soft transition disabled:opacity-40"
                                title="Zoom Out"
                            >
                                <ZoomOut size={16} />
                            </button>

                            <span className="text-xs font-mono text-ink-secondary w-12 text-center select-none font-semibold">
                                {Math.round(zoom * 100)}%
                            </span>

                            <button
                                onClick={() => setZoom(Math.min(2.5, zoom + 0.1))}
                                disabled={!pdfDoc}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas-soft transition disabled:opacity-40"
                                title="Zoom In"
                            >
                                <ZoomIn size={16} />
                            </button>

                            <button
                                onClick={() => setZoom(1.0)}
                                disabled={!pdfDoc || zoom === 1.0}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas-soft transition disabled:opacity-40 ml-1"
                                title="Reset zoom to 100%"
                            >
                                <Maximize2 size={14} />
                            </button>
                        </div>

                        {/* State Backtracking undo/redo */}
                        <div className="flex items-center space-x-1 bg-canvas-soft p-0.5 rounded border border-hairline">
                            <button
                                onClick={handleUndo}
                                disabled={historyIndex === 0}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas active:scale-90 transition disabled:opacity-30 disabled:pointer-events-none"
                                title="Undo (Ctrl+Z)"
                            >
                                <Undo2 size={14} />
                            </button>
                            <button
                                onClick={handleRedo}
                                disabled={historyIndex === history.length - 1}
                                className="p-1 rounded text-ink-secondary hover:bg-canvas active:scale-90 transition disabled:opacity-30 disabled:pointer-events-none"
                                title="Redo"
                            >
                                <Redo2 size={14} />
                            </button>
                        </div>

                    </div>

                    {/* Canvas Render Panel Container */}
                    <div className={`flex-1 overflow-auto p-3 sm:p-6 md:p-8 relative ${pdfDoc ? 'block' : 'flex items-center justify-center'}`}>

                        {pdfDoc ? (
                            <div
                                ref={pdfContainerRef}
                                className="relative bg-canvas shadow-lg rounded border border-hairline select-none transition-shadow mx-auto"
                                style={{
                                    width: viewportDims.width || 'auto',
                                    height: viewportDims.height || 'auto',
                                }}
                            >
                                {/* PDF Page Canvas */}
                                <canvas
                                    ref={pdfCanvasRef}
                                    className="block pointer-events-none"
                                />

                                {/* Konva Sign Placement Canvas */}
                                {processedSigSrc && viewportDims.width > 0 && (
                                    <SignatureCanvas
                                        width={viewportDims.width}
                                        height={viewportDims.height}
                                        signatures={signatures.filter((s) => s.page === currentPage)}
                                        selectedId={selectedId}
                                        onSelect={(id) => setSelectedId(id)}
                                        onChangeSignature={handleSignatureTransform}
                                        onStageClick={() => setSelectedId(null)}
                                    />
                                )}
                            </div>
                        ) : (
                            /* Empty Workspace placeholder (Notion empty state aesthetic) with SEO Guide */
                            <div className="max-w-2xl w-full my-auto py-8 flex flex-col items-center space-y-8 select-text">
                                <div className="max-w-md w-full bg-canvas border border-hairline rounded-xl shadow-sm p-8 text-center">
                                    <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-5 text-primary">
                                        <PenTool size={30} />
                                    </div>

                                    <h2 className="text-xl font-bold tracking-tight text-ink mb-2">
                                        Sign Your PDF Client-Side
                                    </h2>

                                    <p className="text-xs text-ink-secondary leading-relaxed mb-6">
                                        Add signature images directly onto PDF vectors completely in the browser. Zero server upload maintains highest privacy settings.
                                    </p>

                                    <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-3 justify-center">
                                        <button
                                            onClick={() => fileInputRef.current?.click()}
                                            className="flex items-center justify-center space-x-2 bg-primary hover:bg-primary-active active:scale-95 text-canvas text-sm font-semibold py-2 px-6 rounded-full shadow transition"
                                        >
                                            <Upload size={16} />
                                            <span>Upload Document</span>
                                        </button>

                                        <button
                                            onClick={() => sigInputRef.current?.click()}
                                            className="flex justify-center items-center space-x-2 bg-canvas hover:bg-canvas-soft text-ink-secondary text-sm font-semibold py-2 px-6 border border-hairline rounded-full transition"
                                        >
                                            <PenTool size={16} />
                                            <span>Add Signature</span>
                                        </button>
                                    </div>
                                </div>

                                {/* SEO Guide Article for Users */}
                                <div className="w-full text-left bg-canvas border border-hairline rounded-xl p-6 sm:p-8 space-y-5 shadow-xs">
                                    <h3 className="text-base font-bold text-ink flex items-center space-x-2">
                                        <PenTool size={16} className="text-primary" />
                                        <span>Online PDF Signature Guide</span>
                                    </h3>

                                    <div className="space-y-4 text-xs text-ink-secondary leading-relaxed border-t border-hairline pt-4">
                                        <p>
                                            In the modern corporate, administrative, and creative landscape, physical paperwork has rapidly become a relic of the past. The demand to <strong className="text-ink font-semibold">sign pdf</strong> files instantly has transitioned from a convenience to a critical operational requirement. Whether checking off a lease agreement, appending a formal stamp to an invoice, or verifying a business partnership contract, our <strong className="text-ink font-semibold">online pdf signature</strong> solution offers a seamless method to conduct your daily documentation goals online. By integrating modern web standards, you can now <strong className="text-ink font-semibold">sign pdf online</strong> in a highly responsive interface without installing bloated software packages, plugins, or system extensions.
                                        </p>

                                        <h4 className="text-xs font-bold text-ink pt-1 uppercase tracking-wider">
                                            Why Choose a Client-Side Online PDF Signature?
                                        </h4>
                                        <p>
                                            Typical commercial platforms that let you <strong className="text-ink font-semibold">sign pdf online free</strong> share page contents, private metadata, and signature outlines directly with cloud servers. For sensitive papers (such as financial records, NDA drafts, or health reports), sending files to third-party datacenters introduces major security exposures. Our engine resolves this by doing all file processing entirely on your local machine.
                                        </p>
                                        <p>
                                            Your files remain securely inside your local browser sandbox. This creates a secure system where you can <strong className="text-ink font-semibold">sign pdf free</strong> of tracking, storage concerns, or breach risks. In addition, if you need to <strong className="text-ink font-semibold">sign pdf document digitally</strong> without creating login credentials, our platform allows you to <strong className="text-ink font-semibold">sign pdf online free no account</strong>. You get full access to professional signature tools with no signup barriers, no login delays, and no credentials storage concerns. The ability to <strong className="text-ink font-semibold">digitally sign pdf</strong> files securely should be a basic utility available to everyone, everywhere.
                                        </p>

                                        <h4 className="text-xs font-bold text-ink pt-1 uppercase tracking-wider">
                                            Key Features & Customization Options
                                        </h4>
                                        <ul className="list-disc pl-4 space-y-1.5 list-inside">
                                            <li>
                                                <strong className="text-ink font-medium">Automatic Background Removal</strong>: Draw signature on white paper, scan/photo it. The custom canvas processor automatically strips white pixels leaving a clean alpha channel.
                                            </li>
                                            <li>
                                                <strong className="text-ink font-medium">Margin Cropping</strong>: Bounding box auto-detection crops signature margins to ease rotation and scaling.
                                            </li>
                                            <li>
                                                <strong className="text-ink font-medium">Apply to All Pages Checkbox</strong>: Instantly replicates the signature stamp across all sheets.
                                            </li>
                                        </ul>

                                        <h4 className="text-xs font-bold text-ink pt-1 uppercase tracking-wider">
                                            Cross-Platform Support: Sign PDF on iPhone
                                        </h4>
                                        <p>
                                            Users frequently ask <strong className="text-ink font-semibold">how to sign pdf on iphone</strong> or mobile devices when they are away from their offices. Our layout is configured with responsive viewport templates. To <strong className="text-ink font-semibold">sign pdf on iphone</strong>, simply open Safari or Chrome on your mobile device and navigate to our page. Tap "Upload Document" and choose your PDF file. The workspace automatically fits the canvas zoom to your screen width.
                                        </p>
                                        <p>
                                            Upload your signature image, scale the signature element inside the Konva wrapper, and export the completed PDF file straight to your local Files app. Having a responsive <strong className="text-ink font-semibold">online sign pdf</strong> utility in your pocket completely resolves typical mobile signature blockers. Getting your <strong className="text-ink font-semibold">free sign pdf</strong> layouts has never been easier or more secure.
                                        </p>
                                    </div>
                                </div>

                                {/* FAQ Accordion Section for Users */}
                                <div className="w-full text-left bg-canvas border border-hairline rounded-xl p-6 sm:p-8 space-y-5 shadow-xs">
                                    <h3 className="text-base font-bold text-ink">
                                        Frequently Asked Questions (FAQ)
                                    </h3>

                                    <div className="space-y-4 pt-3 border-t border-hairline">
                                        <details className="group border border-hairline rounded-lg bg-canvas p-4 transition hover:border-hairline-hover cursor-pointer">
                                            <summary className="flex justify-between items-center font-semibold text-xs text-ink list-none">
                                                <span>Can I sign a PDF file electronically? (How to sign a PDF)</span>
                                                <span className="transition group-open:rotate-180">
                                                    <svg fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16" className="h-3.5 w-3.5 text-ink-secondary"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                                </span>
                                            </summary>
                                            <p className="mt-3 text-xs text-ink-secondary leading-relaxed border-t border-hairline/50 pt-3 select-text">
                                                Yes, you can <strong className="text-ink font-semibold">sign a pdf file electronically</strong> or digitally with our client-side tools. To <strong className="text-ink font-semibold">sign pdf</strong> files, simply upload your file to the editor, upload your signature graphic, place and orient the signature bounding block, and click save. The system executes all operations instantly inside your local browser memory space.
                                            </p>
                                        </details>

                                        <details className="group border border-hairline rounded-lg bg-canvas p-4 transition hover:border-hairline-hover cursor-pointer">
                                            <summary className="flex justify-between items-center font-semibold text-xs text-ink list-none">
                                                <span>How can I sign PDFs online? (Online PDF Signature)</span>
                                                <span className="transition group-open:rotate-180">
                                                    <svg fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16" className="h-3.5 w-3.5 text-ink-secondary"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                                </span>
                                            </summary>
                                            <p className="mt-3 text-xs text-ink-secondary leading-relaxed border-t border-hairline/50 pt-3 select-text">
                                                To <strong className="text-ink font-semibold">sign pdf online</strong>, navigate to our free page, choose your documents via file picker, and add an <strong className="text-ink font-semibold">online pdf signature</strong> stamp. Our system serves as a web utility, bypassing any requirement for software installations, registration forms, or system plugins.
                                            </p>
                                        </details>

                                        <details className="group border border-hairline rounded-lg bg-canvas p-4 transition hover:border-hairline-hover cursor-pointer">
                                            <summary className="flex justify-between items-center font-semibold text-xs text-ink list-none">
                                                <span>How do I electronically sign a document in PDF? (How to sign a PDF electronically)</span>
                                                <span className="transition group-open:rotate-180">
                                                    <svg fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16" className="h-3.5 w-3.5 text-ink-secondary"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                                </span>
                                            </summary>
                                            <p className="mt-3 text-xs text-ink-secondary leading-relaxed border-t border-hairline/50 pt-3 select-text">
                                                To <strong className="text-ink font-semibold">electronically sign a pdf</strong> or to <strong className="text-ink font-semibold">sign a pdf document</strong>, choose our positioning tools. Upload your document first, choose a signature image, use background-removal to filter white space, and position it on the canvas scale. This allows you to <strong className="text-ink font-semibold">digitally sign a pdf</strong> or <strong className="text-ink font-semibold">electronically sign a document in pdf</strong> cleanly.
                                            </p>
                                        </details>

                                        <details className="group border border-hairline rounded-lg bg-canvas p-4 transition hover:border-hairline-hover cursor-pointer">
                                            <summary className="flex justify-between items-center font-semibold text-xs text-ink list-none">
                                                <span>How to sign pdf with no upload just in browser?</span>
                                                <span className="transition group-open:rotate-180">
                                                    <svg fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16" className="h-3.5 w-3.5 text-ink-secondary"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                                </span>
                                            </summary>
                                            <p className="mt-3 text-xs text-ink-secondary leading-relaxed border-t border-hairline/50 pt-3 select-text">
                                                If you want to <strong className="text-ink font-semibold">sign pdf online free</strong> without uploading document bodies to cloud directories, our serverless architecture is design-tuned to help. The site functions as a client-side sandbox container. This enables you to <strong className="text-ink font-semibold">sign pdf online free no account</strong> and <strong className="text-ink font-semibold">sign pdf free</strong> of tracking risks.
                                            </p>
                                        </details>

                                        <details className="group border border-hairline rounded-lg bg-canvas p-4 transition hover:border-hairline-hover cursor-pointer">
                                            <summary className="flex justify-between items-center font-semibold text-xs text-ink list-none">
                                                <span>How to sign a PDF on iPhone? (How to sign pdf on iphone)</span>
                                                <span className="transition group-open:rotate-180">
                                                    <svg fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16" className="h-3.5 w-3.5 text-ink-secondary"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                                </span>
                                            </summary>
                                            <p className="mt-3 text-xs text-ink-secondary leading-relaxed border-t border-hairline/50 pt-3 select-text">
                                                To <strong className="text-ink font-semibold">sign pdf on iphone</strong> or <strong className="text-ink font-semibold">sign a pdf on iphone</strong>: open Safari on your iOS device, visit our page, load the PDF from your device storage, place the transparent signature box, and tap export. You can customize, fit, and sign contracts anywhere without desktop dependencies.
                                            </p>
                                        </details>

                                        <details className="group border border-hairline rounded-lg bg-canvas p-4 transition hover:border-hairline-hover cursor-pointer">
                                            <summary className="flex justify-between items-center font-semibold text-xs text-ink list-none">
                                                <span>Is signing PDFs online safe? (Digitally sign pdf)</span>
                                                <span className="transition group-open:rotate-180">
                                                    <svg fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16" className="h-3.5 w-3.5 text-ink-secondary"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                                </span>
                                            </summary>
                                            <p className="mt-3 text-xs text-ink-secondary leading-relaxed border-t border-hairline/50 pt-3 select-text">
                                                Standard online platforms present security risks by uploading contracts onto database servers. By contrast, our privacy architecture renders everything inside browser RAM. Neither your PDF nor your typed/drawn signature images are uploaded to any server, making the process 100% safe.
                                            </p>
                                        </details>
                                    </div>

                                    {/* Workspace Footer Links */}
                                    <footer className="w-full text-center py-10 border-t border-hairline mt-12 text-xxs text-ink-muted">
                                        <div className="flex justify-center space-x-6 mb-4 font-semibold text-ink-secondary text-xs">
                                            <a href="/" className="hover:text-primary transition">Sign PDF</a>
                                            <a href="/about" className="hover:text-primary transition">About Us</a>
                                            <a href="/contact" className="hover:text-primary transition">Contact Us</a>
                                            <a href="/privacy" className="hover:text-primary transition">Privacy Policy</a>
                                            <a href="/terms" className="hover:text-primary transition">Terms</a>
                                        </div>
                                        <p className="text-ink-faint">
                                            © 2026 onlinesignpdf.com. All rights reserved. 100% secure, local browser document signing.
                                        </p>
                                    </footer>
                                </div>
                            </div>
                        )}

                        {/* Floating Mobile Page Navigation */}
                        {pdfDoc && (
                            <div className="absolute bottom-32 left-1/2 transform -translate-x-1/2 bg-canvas/90 backdrop-blur-md border border-hairline py-1.5 px-3 rounded-full shadow-lg flex items-center space-x-3 z-30 transition lg:hidden">
                                <button
                                    onClick={selectPrevPage}
                                    disabled={currentPage <= 1}
                                    className="p-1 rounded-full text-ink-secondary hover:bg-canvas-soft active:scale-95 disabled:opacity-30"
                                    title="Previous Page"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <span className="text-xs font-semibold text-ink-secondary tracking-tight select-none">
                                    Page {currentPage} of {totalPages}
                                </span>
                                <button
                                    onClick={selectNextPage}
                                    disabled={currentPage >= totalPages}
                                    className="p-1 rounded-full text-ink-secondary hover:bg-canvas-soft active:scale-95 disabled:opacity-30"
                                    title="Next Page"
                                >
                                    <ChevronRight size={20} />
                                </button>
                            </div>
                        )}

                        {/* Mobile Floating Bottom Action Bar */}
                        {pdfDoc && (
                            <div className="lg:hidden fixed bottom-4 inset-x-4 z-30 flex flex-col bg-canvas/95 backdrop-blur-md border border-hairline p-3 rounded-xl shadow-lg space-y-2.5">

                                {/* Quick Controls Row (Threshold + Apply All) */}
                                {originalSigSrc && (
                                    <div className="flex items-center justify-between space-x-3 pb-2 border-b border-hairline/40">
                                        {/* Threshold BG removal slider */}
                                        <div className="flex-1 flex items-center space-x-2 min-w-0 p-1.5 rounded-lg border border-transparent animate-slider-flash bg-primary/5">
                                            <Sliders size={14} className="text-primary shrink-0 animate-pulse" />
                                            <span className="text-xxs text-ink-secondary font-semibold whitespace-nowrap shrink-0">Remove BG:</span>
                                            <input
                                                type="range"
                                                min="50"
                                                max="255"
                                                value={threshold}
                                                onChange={(e) => setThreshold(Number(e.target.value))}
                                                className="flex-1 h-1 bg-ink-muted/20 rounded-lg appearance-none cursor-pointer accent-primary"
                                            />
                                        </div>

                                        {/* Apply to all pages checkbox */}
                                        <label className="flex items-center space-x-1.5 cursor-pointer shrink-0 select-none border-l border-hairline pl-3">
                                            <input
                                                type="checkbox"
                                                id="mobile-clone-all-tick"
                                                checked={!!isClonedAll}
                                                disabled={!activeSigForClone || totalPages <= 1}
                                                onChange={(e) => {
                                                    if (!activeSigForClone) return;
                                                    const checked = e.target.checked;
                                                    if (checked) {
                                                        const targetPages = Array.from({ length: totalPages }, (_, i) => i + 1);
                                                        let nextSigs = [...signatures];
                                                        targetPages.forEach((pageNum) => {
                                                            if (pageNum === activeSigForClone.page) return;
                                                            // Remove existing duplicates for this active signature parent on target page to prevent stacked overlays
                                                            nextSigs = nextSigs.filter(s => !(s.page === pageNum && s.parentId === activeSigForClone.id));
                                                            const clone = {
                                                                ...activeSigForClone,
                                                                id: `sig_${Date.now()}_clone_${pageNum}`,
                                                                parentId: activeSigForClone.id,
                                                                page: pageNum
                                                            };
                                                            nextSigs.push(clone);
                                                        });
                                                        setSignatures(nextSigs);
                                                        pushHistory(nextSigs);
                                                        confetti({
                                                            particleCount: 50,
                                                            spread: 60,
                                                            origin: { y: 0.85 }
                                                        });
                                                    } else {
                                                        const nextSigs = signatures.filter(s => s.parentId !== activeSigForClone.id);
                                                        setSignatures(nextSigs);
                                                        pushHistory(nextSigs);
                                                    }
                                                }}
                                                className="rounded text-primary focus:ring-primary w-3.5 h-3.5 border-hairline disabled:opacity-30"
                                            />
                                            <span className="text-xxs font-semibold text-ink-secondary whitespace-nowrap">Apply All</span>
                                        </label>
                                    </div>
                                )}

                                {/* Main Actions Row */}
                                <div className="flex items-center justify-between space-x-2">
                                    <button
                                        onClick={() => setMobileSheetOpen(!mobileSheetOpen)}
                                        className={`flex flex-col items-center justify-center py-1.5 px-3 rounded-lg border text-xxs font-semibold transition flex-1 max-w-[85px]
                                            ${mobileSheetOpen
                                                ? 'bg-primary/5 border-primary/20 text-primary'
                                                : 'bg-canvas border-hairline text-ink-secondary hover:bg-canvas-soft'
                                            }
                                        `}
                                    >
                                        <Sliders size={18} className="mb-0.5" />
                                        <span>Settings</span>
                                    </button>

                                    <button
                                        onClick={() => {
                                            if (originalSigSrc) {
                                                placeSignature();
                                            } else {
                                                sigInputRef.current?.click();
                                            }
                                        }}
                                        className="flex-1 bg-canvas hover:bg-canvas-soft border border-hairline text-ink-secondary text-xxs font-semibold py-1.5 px-3 rounded-lg transition flex flex-col items-center justify-center font-sans"
                                    >
                                        <PenTool size={18} className="mb-0.5 text-primary" />
                                        <span>{originalSigSrc ? 'Place on Active Page' : 'Add Signature'}</span>
                                    </button>

                                    <button
                                        onClick={handleExportPdf}
                                        className="flex-1 bg-primary hover:bg-primary-active text-canvas text-xxs font-semibold py-1.5 px-3 rounded-lg shadow-sm transition flex flex-col items-center justify-center active:scale-95"
                                    >
                                        <Download size={18} className="mb-0.5" />
                                        <span>Download</span>
                                    </button>
                                </div>
                            </div>
                        )}

                    </div>

                    {/* Quick instructions status strip */}
                    {pdfDoc && (
                        <div className="bg-canvas border-t border-hairline py-1.5 px-4 text-xxs text-ink-muted flex items-center justify-between shrink-0">
                            <div className="flex items-center space-x-1">
                                <span>Page size:</span>
                                <span className="font-mono">{Math.round(viewportDims.originalWidth || 0)} × {Math.round(viewportDims.originalHeight || 0)} pt</span>
                            </div>
                            <div>
                                {signatures.length === 0 ? (
                                    <span>No signatures placed yet. Click "Filter Signature" and place.</span>
                                ) : (
                                    <span>Placed {signatures.length} signatureInstance(s). Click on items to scale/rotate or hit "Delete" key.</span>
                                )}
                            </div>
                        </div>
                    )}

                </main>
            </div>

        </div>
    );
}
