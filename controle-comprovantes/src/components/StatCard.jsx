import React from 'react';
import { Card, CardContent } from '@/components/ui/card';

export function StatCard({ rotulo, valor, detalhe, Icone }) {
  return (
    <Card size="sm" className="stat-card">
      <CardContent className="flex flex-col gap-2">
        {Icone ? (
          <span className="stat-card-icone">
            <Icone size={15} />
          </span>
        ) : null}
        <span className="mono text-lg font-semibold tracking-tight">{valor}</span>
        <span className="text-xs text-muted-foreground">{rotulo}</span>
        {detalhe ? <span className="text-xs text-muted-foreground">{detalhe}</span> : null}
      </CardContent>
    </Card>
  );
}
