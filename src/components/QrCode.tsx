import { useMemo } from 'react';
import QRCode from 'qrcode';
import { Squircle } from './Squircle';

export interface QrCodeProps {
  value: string;
  label?: string;
}

export function QrCode({ value, label = 'Room QR code' }: QrCodeProps) {
  const { size, pathData } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const data = qr.modules.data;
    const parts: string[] = [];

    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (data[y * n + x]) {
          parts.push(`M${x},${y}h1v1h-1z`);
        }
      }
    }

    return { size: n, pathData: parts.join('') };
  }, [value]);

  return (
    <Squircle radius={12} borderWidth={2} borderColor="#000000" className="qr-box">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${size} ${size}`}
        width="100%"
        height="100%"
        shapeRendering="crispEdges"
      >
        <rect width={size} height={size} fill="#ffffff" />
        <path d={pathData} fill="#000000" />
      </svg>
    </Squircle>
  );
}
