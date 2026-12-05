import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{
      minHeight: '70vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '32px 16px',
      textAlign: 'center',
      fontFamily: 'system-ui, -apple-system, sans-serif'
    }}>
      <h1 style={{ fontSize: '3.5rem', fontWeight: 800, color: '#1e293b', margin: '0 0 8px 0' }}>
        404
      </h1>
      <h2 style={{ fontSize: '1.25rem', fontWeight: 600, color: '#475569', marginBottom: '12px' }}>
        Page Not Found
      </h2>
      <p style={{ color: '#64748b', fontSize: '0.95rem', maxWidth: '420px', marginBottom: '24px', lineHeight: 1.5 }}>
        The page you are looking for does not exist or has been moved.
      </p>
      <Link
        href="/dashboard"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 22px',
          backgroundColor: '#2563eb',
          color: '#ffffff',
          borderRadius: '6px',
          textDecoration: 'none',
          fontWeight: 600,
          fontSize: '0.9rem',
          boxShadow: '0 1px 3px rgba(37, 99, 235, 0.2)'
        }}
      >
        Return to Dashboard
      </Link>
    </div>
  );
}

