'use client';

import React, { useState } from 'react';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';
import BroadcastStatementsModal from './BroadcastStatementsModal';

interface SummaryMember {
  id: string;
  full_name: string;
  phone_number?: string;
  phone?: string;
  email?: string;
  arrears_brought_forward?: number;
  annual_assessment?: number;
  total_assessed: string | number;
  total_paid: string | number;
  outstanding_balance: string | number;
  payment_status: string;
}

interface FinancialSummaryExportButtonsProps {
  summaries: SummaryMember[];
  totalAssessed: number;
  totalAnnualBilled?: number;
  totalPriorArrearsBF?: number;
  totalPaid: number;
  totalOutstanding: number;
  delinquentCount: number;
  collectionRate: number;
  selectedYear?: number | 'all';
}

function getStatusLabel(m: any) {
  const assessed = parseFloat(m.total_assessed as string || '0');
  const paid = parseFloat(m.total_paid as string || '0');
  const balance = parseFloat(m.outstanding_balance as string || '0');
  const isDeceased = m.is_deceased || m.status === 'Deceased' || m.payment_status === 'exempt_deceased';
  const isSeniorExempt = m.is_senior_exempt || (m.age && m.age >= 80) || m.payment_status === 'exempt_senior';

  if (isDeceased) return 'Exempt (Roll of Honor)';
  if (isSeniorExempt) return 'Exempt (Senior 80+)';
  if (assessed <= 0 || m.payment_status === 'unassessed_new' || m.payment_status === 'unassessed') return 'Not Billed (New Initiate)';
  if (balance <= 0 || m.payment_status === 'fully_paid' || m.payment_status === 'paid') return 'Fully Paid';
  if (paid > 0 || m.payment_status === 'partially_paid') return 'Partially Paid';
  return 'Delinquent';
}

export default function FinancialSummaryExportButtons({
  summaries,
  totalAssessed,
  totalAnnualBilled = totalAssessed,
  totalPriorArrearsBF = 0,
  totalPaid,
  totalOutstanding,
  delinquentCount,
  collectionRate,
  selectedYear = 'all',
}: FinancialSummaryExportButtonsProps) {
  const isSingleYear = typeof selectedYear === 'number';
  const yearLabel = isSingleYear ? String(selectedYear) : 'All Years';

  const fmtSigned = (val: number) =>
    val < 0
      ? `(₵${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
      : `₵${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const downloadCSV = () => {
    if (!summaries.length) return;

    const headers = isSingleYear
      ? [
          "Brother's Name",
          'Phone Number',
          'Email',
          'Arrears / (Credit) B/F (₵)',
          `${yearLabel} Billed (₵)`,
          `Total Due ${yearLabel} (₵)`,
          `${yearLabel} Paid (₵)`,
          'Outstanding Balance (₵)',
          'Payment Status',
        ]
      : [
          "Brother's Name",
          'Phone Number',
          'Email',
          'Total Assessed (₵)',
          'Total Paid (₵)',
          'Outstanding Balance (₵)',
          'Payment Status',
        ];

    const rows = summaries.map(m =>
      isSingleYear
        ? [
            m.full_name || '',
            m.phone_number || m.phone || '',
            m.email || '',
            Number(m.arrears_brought_forward || 0).toFixed(2),
            Number(m.annual_assessment || 0).toFixed(2),
            parseFloat((m.total_assessed as string) || '0').toFixed(2),
            parseFloat((m.total_paid as string) || '0').toFixed(2),
            parseFloat((m.outstanding_balance as string) || '0').toFixed(2),
            getStatusLabel(m),
          ]
        : [
            m.full_name || '',
            m.phone_number || m.phone || '',
            m.email || '',
            parseFloat((m.total_assessed as string) || '0').toFixed(2),
            parseFloat((m.total_paid as string) || '0').toFixed(2),
            parseFloat((m.outstanding_balance as string) || '0').toFixed(2),
            getStatusLabel(m),
          ]
    );

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `financial_summaries_${isSingleYear ? yearLabel : 'all'}_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups to print this report.');
      return;
    }

    const rowsHtml = summaries.map(m => {
      const bf = Number(m.arrears_brought_forward || 0);
      const billed = Number(m.annual_assessment || 0);
      const balance = parseFloat(m.outstanding_balance as string || '0');
      const statusLabel = getStatusLabel(m);
      const statusColor = statusLabel.startsWith('Exempt')
        ? '#4338ca'
        : statusLabel === 'Fully Paid'
        ? '#16a34a'
        : statusLabel === 'Partially Paid'
        ? '#d97706'
        : statusLabel.startsWith('Not Billed')
        ? '#475569'
        : '#dc2626';

      return `
        <tr>
          <td>
            <strong>${m.full_name}</strong>
            <div style="font-size: 9px; color: #64748b; margin-top: 2px;">ID: ${m.id.substring(0, 8).toUpperCase()}</div>
          </td>
          <td>${m.phone_number || m.phone || '—'}<br/><span style="font-size: 11px; color: #64748b;">${m.email || '—'}</span></td>
          ${
            isSingleYear
              ? `<td style="text-align: right; font-weight: 600; color: ${bf > 0 ? '#b91c1c' : bf < 0 ? '#15803d' : '#64748b'};">${fmtSigned(bf)}</td>
                 <td style="text-align: right; font-weight: 600;">₵${billed.toFixed(2)}</td>`
              : `<td style="text-align: right; font-weight: 600;">₵${parseFloat(m.total_assessed as string || '0').toFixed(2)}</td>`
          }
          <td style="text-align: right; font-weight: 600; color: #16a34a;">₵${parseFloat(m.total_paid as string || '0').toFixed(2)}</td>
          <td style="text-align: right; font-weight: 700; color: ${balance > 0 ? '#d97706' : '#16a34a'};">${fmtSigned(balance)}</td>
          <td style="text-align: center;"><span style="color: ${statusColor}; font-weight: 700;">${statusLabel}</span></td>
        </tr>
      `;
    }).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>KSJI Member Financial Summaries</title>
          <style>
            body { font-family: 'Segoe UI', Arial, sans-serif; padding: 40px; color: #10233f; }
            .report-header { text-align: center; margin-bottom: 30px; border-bottom: 3px solid #C9A84C; padding-bottom: 20px; }
            .report-header h1 { text-transform: uppercase; letter-spacing: 2px; margin: 0; font-size: 24px; color: #10233f; }
            .report-header p { color: #C9A84C; font-weight: 700; margin: 5px 0 0 0; }
            
            .summary-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 30px; }
            .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px; text-align: center; }
            .card h3 { margin: 0 0 5px; font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; }
            .card .val { font-size: 18px; font-weight: 700; color: #10233f; }
            
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { text-align: left; padding: 10px; border-bottom: 2px solid #10233f; font-size: 12px; text-transform: uppercase; background: #f1f5f9; }
            td { padding: 10px; border-bottom: 1px solid #eee; font-size: 12px; }
            .attribution-block { margin-top: 32px; padding-top: 14px; border-top: 1px dashed #cbd5e1; display: flex; justify-content: space-between; align-items: center; }
            .attr-office { font-size: 12px; font-weight: 800; color: #10233f; }
            .attr-sub { font-size: 11px; color: #64748b; }
            .footer { margin-top: 24px; text-align: center; font-size: 11px; color: #64748b; }
            @page { margin: 1.5cm; }
          </style>
        </head>
        <body onload="window.print(); window.onafterprint = function() { window.close(); }">
          <div class="report-header">
            <h1>Knights of St. John International</h1>
            <p>${isSingleYear ? `${yearLabel} ` : 'Cumulative '}Member Financial Summaries — Generated ${formatDisplayDate(new Date().toISOString())}</p>
          </div>
          
          <div class="summary-cards">
            <div class="card">
              <h3>${isSingleYear ? `${yearLabel} Billed (+B/F: ${fmtSigned(totalPriorArrearsBF)})` : 'Total Assessed'}</h3>
              <div class="val">₵${(isSingleYear ? totalAnnualBilled : totalAssessed).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div class="card">
              <h3>${isSingleYear ? `${yearLabel} Collected` : 'Total Collected'} (${collectionRate.toFixed(1)}%)</h3>
              <div class="val" style="color: #16a34a;">₵${totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div class="card">
              <h3>Net Outstanding</h3>
              <div class="val" style="color: #d97706;">${fmtSigned(totalOutstanding)}</div>
            </div>
            <div class="card">
              <h3>Delinquent (${yearLabel})</h3>
              <div class="val" style="color: #dc2626;">${delinquentCount}</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Brother Name</th>
                <th>Contact Info</th>
                ${
                  isSingleYear
                    ? `<th style="text-align: right">Arrears/(Credit) B/F</th>
                       <th style="text-align: right">${yearLabel} Billed</th>`
                    : `<th style="text-align: right">Assessed</th>`
                }
                <th style="text-align: right">${isSingleYear ? `${yearLabel} Paid` : 'Paid'}</th>
                <th style="text-align: right">Outstanding</th>
                <th style="text-align: center">Status</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
          <div class="attribution-block">
            <div>
              <div class="attr-office">Issued Electronically by the Financial Secretary</div>
              <div class="attr-sub">St. Margaret-Mary Commandery #500</div>
            </div>
            <div class="attr-sub">Official Soft-Copy Financial Report • Valid without physical signature</div>
          </div>

          <div class="footer">
            <p>Confidential — For Official KSJI Financial Registrar Use Only</p>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <button 
        onClick={downloadCSV}
        className="btn btn-secondary"
        style={{ padding: '8px 16px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        📥 Download CSV
      </button>
      <button 
        onClick={handlePrint}
        className="btn btn-primary"
        style={{ padding: '8px 16px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--gold)', color: 'var(--navy)', border: 'none' }}
      >
        🖨️ Print Financial Statement
      </button>
    </div>
  );
}
