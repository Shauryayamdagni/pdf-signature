import React, { useState, useEffect, useRef } from 'react';
import { Stage, Layer, Image as KonvaImage, Transformer } from 'react-konva';

// Custom hook to load base64/URL image
function useSignatureImage(src) {
    const [image, setImage] = useState(null);

    useEffect(() => {
        if (!src) {
            setImage(null);
            return;
        }
        const img = new window.Image();
        img.src = src;
        img.onload = () => {
            setImage(img);
        };
    }, [src]);

    return image;
}

// Single signature element component
const SignatureElement = ({ shapeProps, isSelected, onSelect, onChange }) => {
    const shapeRef = useRef();
    const trRef = useRef();
    const image = useSignatureImage(shapeProps.imageSrc);

    useEffect(() => {
        if (isSelected && trRef.current && shapeRef.current) {
            // Attach transformer to image node
            trRef.current.nodes([shapeRef.current]);
            trRef.current.getLayer().batchDraw();
        }
    }, [isSelected, shapeProps.imageSrc]); // Redraw when selection or src changes

    // Redraw immediately when image loads to prevent blank screen race conditions
    useEffect(() => {
        if (image && shapeRef.current) {
            const layer = shapeRef.current.getLayer();
            if (layer) {
                layer.batchDraw();
            }
        }
    }, [image]);

    return (
        <React.Fragment>
            <KonvaImage
                onClick={onSelect}
                onTap={onSelect}
                ref={shapeRef}
                {...shapeProps}
                image={image || undefined}
                draggable
                onDragEnd={(e) => {
                    onChange({
                        ...shapeProps,
                        x: e.target.x(),
                        y: e.target.y(),
                    });
                }}
                onTransformEnd={(e) => {
                    // transformer changes scale of the node
                    // and also its rotation
                    const node = shapeRef.current;
                    if (!node) return;

                    const scaleX = node.scaleX();
                    const scaleY = node.scaleY();

                    // Reset scale to 1 and change width/height instead
                    node.scaleX(1);
                    node.scaleY(1);

                    onChange({
                        ...shapeProps,
                        x: node.x(),
                        y: node.y(),
                        width: Math.max(5, node.width() * scaleX),
                        height: Math.max(5, node.height() * scaleY),
                        rotation: node.rotation(),
                    });
                }}
            />
            {isSelected && (
                <Transformer
                    ref={trRef}
                    boundBoxFunc={(oldBox, newBox) => {
                        // Limit minimum size
                        if (newBox.width < 10 || newBox.height < 10) {
                            return oldBox;
                        }
                        return newBox;
                    }}
                    rotateAnchorOffset={25}
                    anchorSize={8}
                    anchorCornerRadius={4}
                    anchorStroke="#0075de"
                    anchorFill="#ffffff"
                    borderStroke="#0075de"
                    borderStrokeWidth={1.5}
                />
            )}
        </React.Fragment>
    );
};

export default function SignatureCanvas({
    width,
    height,
    signatures,
    selectedId,
    onSelect,
    onChangeSignature,
    onStageClick,
}) {
    const handleStageMouseDown = (e) => {
        // Deselect if clicked on empty space
        const clickedOnEmpty = e.target === e.target.getStage();
        if (clickedOnEmpty) {
            onStageClick();
        }
    };

    return (
        <Stage
            width={width}
            height={height}
            onMouseDown={handleStageMouseDown}
            onTouchStart={handleStageMouseDown}
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                zIndex: 20,
                pointerEvents: 'auto',
            }}
        >
            <Layer>
                {signatures.map((sig) => (
                    <SignatureElement
                        key={sig.id}
                        shapeProps={sig}
                        isSelected={sig.id === selectedId}
                        onSelect={() => onSelect(sig.id)}
                        onChange={(newAttrs) => {
                            onChangeSignature(sig.id, newAttrs);
                        }}
                    />
                ))}
            </Layer>
        </Stage>
    );
}
