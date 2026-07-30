import React from 'react';

export default function Badge({ cor, children }) {
  return (
    <span className="badge" style={{ color: cor, borderColor: cor + '55', background: cor + '14' }}>
      {children}
    </span>
  );
}