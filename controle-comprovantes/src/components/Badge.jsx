import React from 'react';
import { Badge as BadgeUI } from '@/components/ui/badge';

// color-mix aceita hex e var(--token); concatenar '55' so funcionava com hex.
export default function Badge({ cor, children }) {
  return (
    <BadgeUI
      variant="outline"
      style={{
        color: cor,
        borderColor: `color-mix(in srgb, ${cor} 33%, transparent)`,
        background: `color-mix(in srgb, ${cor} 8%, transparent)`
      }}
    >
      {children}
    </BadgeUI>
  );
}
