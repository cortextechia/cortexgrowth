'use client';

import { useState } from 'react';
import { AREAS, AccessArea } from '@/lib/acessos';
import { User, UserRole } from '@/types';

/** O que este vendedor ou Viewer vê. O CRM está sempre ligado; o resto o admin escolhe. */
export default function AcessosModal({ user, onSave, onClose }: {
  user: User;
  onSave: (blockedAreas: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const [bloqueadas, setBloqueadas] = useState<string[]>(user.blockedAreas ?? []);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  // Disparos, Automações e Produtos não existem para o Viewer.
  const areas = AREAS.filter((a) => !a.soVendedor || user.role === UserRole.USER);
  const alternar = (id: AccessArea) =>
    setBloqueadas((b) => (b.includes(id) ? b.filter((x) => x !== id) : [...b, id]));

  const salvar = async () => {
    setSalvando(true);
    setErro('');
    try {
      await onSave(bloqueadas);
      onClose();
    } catch (e) {
      const resposta = (e as { response?: { data?: { message?: string } } }).response;
      setErro(resposta?.data?.message ?? 'Não foi possível salvar. Tente de novo.');
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={`Acessos de ${user.name}`}
        className="flex max-h-[90vh] w-full max-w-md flex-col rounded-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-md)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3">
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Acessos de {user.name}</h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            O que estiver desligado some do menu dessa pessoa e o sistema não entrega os dados.
          </p>
        </div>

        <div className="overflow-y-auto px-5 pb-2">
          <p className="pt-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>CRM</p>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <div>
              <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Funil, contatos, tarefas e WhatsApp</p>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Sempre ligado.</p>
            </div>
            <button type="button" role="switch" aria-checked disabled aria-label="CRM sempre ligado" className="ui-switch" />
          </div>
          {areas.map((a, i) => (
            <div key={a.id}>
              {a.grupo === 'Gestão' && areas[i - 1]?.grupo !== 'Gestão' && (
                <p className="mt-2 pt-4 text-xs font-semibold" style={{ color: 'var(--text-secondary)', borderTop: '1px solid var(--border)' }}>Gestão</p>
              )}
              <div className="flex items-center justify-between gap-4 py-2.5">
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{a.titulo}</p>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{a.texto}</p>
                </div>
                <button
                  type="button" role="switch" className="ui-switch"
                  aria-checked={!bloqueadas.includes(a.id)} aria-label={a.titulo}
                  onClick={() => alternar(a.id)}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
          {erro && <span className="mr-auto text-sm" style={{ color: 'var(--badge-error-text)' }}>{erro}</span>}
          <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="button" className="ui-btn ui-btn-primary" disabled={salvando} onClick={() => void salvar()}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}
