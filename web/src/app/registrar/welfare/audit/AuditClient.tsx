'use client';

import React, { useEffect, useState } from 'react';
import { getWelfareAuditLog } from '@/services/welfareService';
import type { SafeAuditEntry } from '@/lib/utils/auditJournal';

const ACTION_LABELS: Record<string, string> = {
  contribution_add: '💳 Contribution Added',
  contribution_edit: '✏️ Contribution Edited',
  contribution_delete: '🗑️ Contribution Deleted',
  disbursement_add: '🎁 Disbursement Added',
  disbursement_edit: '✏️ Disbursement Edited',
  disbursement_delete: '🗑️ Disbursement Deleted',
  category_change: '⚙️ Category Rule Change',
  rate_change: '📐 Contribution Rate Set',
  opening_balance_change: '⚖️ Pre-2022 Opening Balance Updated',
};

export default function WelfareAuditClient() {
  const [logs, setLogs] = useState<SafeAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  useEffect(() => {
    loadAuditLog();
  }, [actionFilter]);

  async function loadAuditLog() {
    setLoading(true);
    try {
      const data = await getWelfareAuditLog({ action: actionFilter || undefined });
      setLogs(data);
    } catch (err) {
      console.error('Failed to load welfare audit trail:', err);
    } finally {
      setLoading(false);
    }
  }

  const downloadCSV = () => {
    const headers = ['Date & Time', 'Action', 'Target Member', 'Executed By', 'Journal Summary'];
    const rows = logs.map(entry => [
      new Date(entry.changedAt).toLocaleString(),
      ACTION_LABELS[entry.action]?.replace(/^[^\w]+/, '').trim() || entry.action,
      entry.targetMember,
      entry.executedBy,
      entry.summaryLine,
    ]);
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers, ...rows]
        .map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `welfare_audit_trail_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div style={{ fontFamily: 'Inter, sans-serif' }}>
      {/* Controls & Filter Bar */}
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <select
          value={actionFilter}
          onChange={e => setActionFilter(e.target.value)}
          style={{ padding: '10px 16px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14, background: 'white' }}
        >
          <option value="">All Welfare Actions</option>
          <option value="contribution_add">Contribution Added</option>
          <option value="contribution_delete">Contribution Deleted</option>
          <option value="disbursement_add">Disbursement Added</option>
          <option value="disbursement_delete">Disbursement Deleted</option>
          <option value="opening_balance_change">Pre-2022 Opening Balance Updated</option>
          <option value="category_change">Category Rule Change</option>
          <option value="rate_change">Contribution Rate Set</option>
        </select>

        <div style={{ display: 'flex', gap: 12 }}>
          <button
            onClick={downloadCSV}
            style={{ background: '#F1F5F9', border: '1px solid #CBD5E1', padding: '10px 20px', borderRadius: 8, fontWeight: 700, cursor: 'pointer' }}
          >
            📥 Export Audit CSV
          </button>
          <button
            onClick={() => window.print()}
            style={{ background: '#334155', color: 'white', border: 'none', padding: '10px 20px', borderRadius: 8, fontWeight: 800, cursor: 'pointer' }}
          >
            🖨️ Print Journal
          </button>
        </div>
      </div>

      {/* Audit Log Table */}
      <div style={{ background: 'white', borderRadius: 16, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#64748B' }}>Loading welfare audit trail...</div>
        ) : logs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8' }}>No welfare audit entries found.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', textAlign: 'left' }}>
                <th style={{ padding: '12px 16px' }}>Date &amp; Time</th>
                <th style={{ padding: '12px 16px' }}>Action</th>
                <th style={{ padding: '12px 16px' }}>Target Member</th>
                <th style={{ padding: '12px 16px' }}>Executed By</th>
                <th style={{ padding: '12px 16px' }}>Journal Summary</th>
                <th className="no-print" style={{ padding: '12px 16px', textAlign: 'center' }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map(entry => {
                const isExpanded = expandedKey === entry.key;
                const hasDetails =
                  entry.previousDetails.length > 0 || entry.recordedDetails.length > 0 || Boolean(entry.reason);
                return (
                  <React.Fragment key={entry.key}>
                    <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '14px 16px', color: '#64748B', whiteSpace: 'nowrap' }}>
                        {new Date(entry.changedAt).toLocaleString()}
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <span
                          style={{
                            padding: '4px 10px',
                            borderRadius: 100,
                            fontSize: 12,
                            fontWeight: 700,
                            background:
                              entry.action === 'rate_change' || entry.action === 'opening_balance_change'
                                ? '#EDE9FE'
                                : entry.action.includes('delete')
                                ? '#FEF2F2'
                                : entry.action.includes('disbursement')
                                ? '#FFFBEB'
                                : '#ECFDF5',
                            color:
                              entry.action === 'rate_change' || entry.action === 'opening_balance_change'
                                ? '#5B21B6'
                                : entry.action.includes('delete')
                                ? '#991B1B'
                                : entry.action.includes('disbursement')
                                ? '#B45309'
                                : '#065F46',
                          }}
                        >
                          {ACTION_LABELS[entry.action] || entry.action}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', fontWeight: 700, color: '#0F172A' }}>
                        {entry.targetMember}
                      </td>
                      <td style={{ padding: '14px 16px', fontWeight: 600, color: '#334155' }}>
                        {entry.executedBy}
                      </td>
                      <td style={{ padding: '14px 16px', color: '#475569', fontSize: 12.5, maxWidth: 320 }}>
                        {entry.summaryLine}
                      </td>
                      <td className="no-print" style={{ padding: '14px 16px', textAlign: 'center' }}>
                        {hasDetails ? (
                          <button
                            onClick={() => setExpandedKey(isExpanded ? null : entry.key)}
                            style={{ background: 'none', border: 'none', color: '#2563EB', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}
                          >
                            {isExpanded ? 'Hide Details ▲' : 'View Details ▼'}
                          </button>
                        ) : (
                          <span style={{ color: '#94A3B8' }}>—</span>
                        )}
                      </td>
                    </tr>
                    {isExpanded && hasDetails && (
                      <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                        <td colSpan={6} style={{ padding: 16 }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, fontSize: 12.5 }}>
                            {entry.previousDetails.length > 0 && (
                              <div style={{ background: '#FFF5F5', padding: 14, borderRadius: 10, border: '1px solid #FECACA' }}>
                                <strong style={{ color: '#991B1B', display: 'block', marginBottom: 8 }}>Previous Record</strong>
                                {entry.previousDetails.map((d, i) => (
                                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0', borderBottom: '1px dashed #FECACA' }}>
                                    <span style={{ color: '#7F1D1D', fontWeight: 600 }}>{d.label}:</span>
                                    <span style={{ color: '#0F172A', fontWeight: 700, textAlign: 'right' }}>{d.value}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {entry.recordedDetails.length > 0 && (
                              <div style={{ background: '#F0FDF4', padding: 14, borderRadius: 10, border: '1px solid #BBF7D0' }}>
                                <strong style={{ color: '#166534', display: 'block', marginBottom: 8 }}>Recorded Update</strong>
                                {entry.recordedDetails.map((d, i) => (
                                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0', borderBottom: '1px dashed #BBF7D0' }}>
                                    <span style={{ color: '#14532D', fontWeight: 600 }}>{d.label}:</span>
                                    <span style={{ color: '#0F172A', fontWeight: 700, textAlign: 'right' }}>{d.value}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          {entry.reason && (
                            <div style={{ marginTop: 10, padding: '10px 14px', background: 'white', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, color: '#334155' }}>
                              <strong>Journal Memo / Reason:</strong> {entry.reason}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Official Electronic Welfare Treasurer Attribution Block */}
      <div
        style={{
          marginTop: 24,
          paddingTop: 16,
          borderTop: '1px dashed #CBD5E1',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          pageBreakInside: 'avoid',
        }}
      >
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
            Issued Electronically by the Welfare Treasurer
          </div>
          <div style={{ fontSize: 11, color: '#64748B' }}>
            St. Margaret-Mary Commandery #500 • Welfare Financial Audit Journal
          </div>
        </div>
        <div style={{ fontSize: 11, color: '#64748B', textAlign: 'right' }}>
          <div>Official Soft-Copy Welfare Report • Valid without physical signature</div>
          <div>Generated on {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
        </div>
      </div>
    </div>
  );
}
