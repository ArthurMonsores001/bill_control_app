import React from 'react';
import { Card, CardContent } from '@/components/ui/card';

export function StatCard({ rotulo, valor, detalhe }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{rotulo}</span>
        <span className="mono text-lg font-semibold tracking-tight">{valor}</span>
        {detalhe ? <span className="text-xs text-muted-foreground">{detalhe}</span> : null}
      </CardContent>
    </Card>
  );
}
