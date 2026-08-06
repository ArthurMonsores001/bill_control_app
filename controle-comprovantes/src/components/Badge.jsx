import React from 'react';
import { Badge as BadgeUI } from '@/components/ui/badge';

export default function Badge({ cor, children }) {
  return (
    <BadgeUI
      variant="outline"
      style={{ color: cor, borderColor: cor + '55', background: cor + '14' }}
    >
      {children}
    </BadgeUI>
  );
}
