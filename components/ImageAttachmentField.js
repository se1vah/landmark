'use client';

import { useState, useRef } from 'react';
import { optimizeImageToDataUrl } from '@/lib/imageUpload';

/**
 * Reusable Image Upload / Attachment Field
 * - Supports PNG, JPG, JPEG, WEBP
 * - Client-side resize & Base64 Data URL optimization
 * - Preview with preserved aspect ratio + Change & Remove actions
 */
export default function ImageAttachmentField({
  id,
  label,
  badge = 'Optional',
  helperText = 'Supports PNG, JPG, JPEG, WEBP',
  value = '',
  onChange,
  disabled = false,
  error = '',
  maxDimension = 800,
  preserveSharpness = false,
  previewType = 'logo', // 'logo' | 'qr' | 'signature'
}) {
  const inputRef = useRef(null);
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleFileSelect = async (file) => {
    if (!file || disabled) return;
    setLocalError('');
    setProcessing(true);
    try {
      const dataUrl = await optimizeImageToDataUrl(file, {
        maxDimension,
        quality: 0.9,
        preserveSharpness,
      });
      onChange?.(dataUrl);
    } catch (err) {
      setLocalError(err?.message || 'Failed to process selected image.');
    } finally {
      setProcessing(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    if (disabled || processing) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleRemove = () => {
    if (disabled || processing) return;
    setLocalError('');
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    onChange?.('');
  };

  const previewClass =
    previewType === 'qr'
      ? 'img-attach-preview-box img-attach-preview-qr'
      : previewType === 'signature'
      ? 'img-attach-preview-box img-attach-preview-signature'
      : 'img-attach-preview-box img-attach-preview-logo';

  const displayError = error || localError;

  return (
    <div className="form-group">
      {label && (
        <label className="form-label" htmlFor={id}>
          <span>{label}</span>
          {badge && <span className="optional-badge">{badge}</span>}
        </label>
      )}

      <input
        ref={inputRef}
        id={id}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        onChange={handleInputChange}
        disabled={disabled || processing}
        style={{ display: 'none' }}
      />

      {value ? (
        <div className={`img-attach-card ${displayError ? 'has-error' : ''}`}>
          <div className={previewClass}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt={`${label || 'Uploaded'} preview`}
              className="img-attach-preview-img"
            />
          </div>

          <div className="img-attach-meta">
            <div className="img-attach-status">
              <span className="img-attach-dot" />
              <span>Image attached &amp; optimized</span>
            </div>
            <p className="img-attach-helper">{helperText}</p>

            <div className="img-attach-actions">
              <button
                type="button"
                className="btn-secondary img-attach-btn"
                onClick={() => inputRef.current?.click()}
                disabled={disabled || processing}
              >
                {processing ? 'Optimizing...' : 'Change'}
              </button>
              <button
                type="button"
                className="btn-secondary img-attach-btn img-attach-btn-danger"
                onClick={handleRemove}
                disabled={disabled || processing}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          className={`img-attach-dropzone ${disabled ? 'is-disabled' : ''} ${displayError ? 'has-error' : ''}`}
          onClick={() => !disabled && !processing && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !disabled && !processing) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
        >
          {processing ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="spinner spinner-primary" style={{ width: 20, height: 20 }} />
              <span style={{ fontSize: '0.88rem', color: '#475569', fontWeight: 500 }}>
                Optimizing image...
              </span>
            </div>
          ) : (
            <>
              <div className="img-attach-upload-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <polyline points="21 15 16 10 5 21" />
                </svg>
              </div>
              <div className="img-attach-drop-text">
                <strong>Click to upload</strong> or drag and drop
              </div>
              <div className="img-attach-helper">{helperText}</div>
            </>
          )}
        </div>
      )}

      {displayError && <div className="field-error-text">{displayError}</div>}
    </div>
  );
}
