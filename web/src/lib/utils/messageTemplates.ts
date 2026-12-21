import {
  formatDisplayDate,
  interpolateTemplateVariables,
  findUnresolvedPlaceholders,
} from '@/lib/utils/ksji-logic';

export type TemplateId =
  | 'payment_reminder'
  | 'meeting_notice'
  | 'financial_statement'
  | 'general';

export interface TemplateVariables {
  memberName?: string;
  [key: string]: string | number | undefined | null;
}

export interface RenderedTemplate {
  subject?: string;
  html: string;
  text: string;
}

/**
 * Pure canonical template engine shared by both server dispatchers (Email/SMS)
 * and client-side live message previews so previews always match delivered output bit-for-bit.
 */
export function renderMessageTemplate(
  templateId: TemplateId,
  variables: TemplateVariables
): RenderedTemplate {
  const name = variables.memberName || 'Brother';

  switch (templateId) {
    case 'financial_statement': {
      const hasBreakdown =
        variables.arrearsBF !== undefined && variables.annualBilled !== undefined;
      const stmtYear = Number(variables.year || new Date().getFullYear());
      const bfNum = Number(variables.arrearsBF || 0);
      const annualNum = Number(variables.annualBilled || 0);
      const paidNum = Number(variables.paid || 0);
      const balNum = Number(variables.balance || 0);

      const fmtMoney = (n: number) =>
        Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      const assessed = Number(variables.assessed || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const paid = fmtMoney(paidNum);
      const balance =
        balNum < 0 ? `(GHS ${fmtMoney(balNum)}) Credit` : `GHS ${fmtMoney(balNum)}`;
      const bfText =
        bfNum > 0
          ? `GHS ${fmtMoney(bfNum)} (Arrears)`
          : bfNum < 0
          ? `(GHS ${fmtMoney(bfNum)}) (Credit)`
          : 'GHS 0.00';
      const asOf = variables.statementDate || formatDisplayDate(new Date().toISOString());

      return {
        subject: hasBreakdown
          ? `KSJI 500 ${stmtYear} Dues Statement - ${name}`
          : `KSJI St. John Dues & Assessment Statement - ${name}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
            <div style="text-align: center; border-bottom: 2px solid #800020; padding-bottom: 15px; margin-bottom: 20px;">
              <h2 style="color: #800020; margin: 0;">Knights of St. John International</h2>
              <h4 style="color: #4a5568; margin: 5px 0 0 0;">Commandery No. 500 &mdash; ${hasBreakdown ? `${stmtYear} Financial Statement` : 'Financial Statement'}</h4>
            </div>
            <p>Dear <strong>${name}</strong>,</p>
            <p>Here is your ${hasBreakdown ? `<strong>${stmtYear}</strong> annual dues breakdown` : 'dues and assessment ledger standing'} as of <strong>${asOf}</strong>:</p>
            <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background-color: #f8fafc;">
              ${
                hasBreakdown
                  ? `
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">${bfNum < 0 ? 'Prior Credit Brought Forward:' : `Prior Arrears Brought Forward (from ${stmtYear - 1}):`}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: ${bfNum < 0 ? '#16a34a' : bfNum > 0 ? '#b91c1c' : '#475569'};">${bfText}</td>
              </tr>
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">${stmtYear} Annual Dues Billed:</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold;">GHS ${fmtMoney(annualNum)}</td>
              </tr>
              <tr style="background-color: #eef2ff;">
                <td style="padding: 10px; border: 1px solid #e2e8f0; font-weight: bold;">Total Obligation (${stmtYear}):</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold;">GHS ${assessed}</td>
              </tr>
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">Less: Payments Credited (${stmtYear}):</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: #16a34a;">GHS ${paid}</td>
              </tr>`
                  : `
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">Total Assessed:</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold;">GHS ${assessed}</td>
              </tr>
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">Total Paid / Credited:</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: #16a34a;">GHS ${paid}</td>
              </tr>`
              }
              <tr style="background-color: ${balNum > 0 ? '#fef2f2' : '#f0fdf4'};">
                <td style="padding: 10px; border: 1px solid #e2e8f0; font-weight: bold; color: ${balNum > 0 ? '#991b1b' : '#166534'};">${balNum < 0 ? 'Credit Balance:' : 'Outstanding Balance:'}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: ${balNum > 0 ? '#991b1b' : '#166534'};">${balance}</td>
              </tr>
            </table>
            <p style="font-size: 0.9em; color: #64748b;">
              Please arrange with the Financial Registrar or via Mobile Money to settle any outstanding balance promptly. Thank you for your continued commitment and fraternity.
            </p>
            <p style="margin-top: 25px; border-top: 1px solid #e2e8f0; padding-top: 15px; color: #475569;">
              Fraternally,<br/>
              <strong>Financial Registrar</strong><br/>
              KSJI Commandery No. 500
            </p>
          </div>
        `,
        text: hasBreakdown
          ? `KSJI 500 (${stmtYear} Statement, ${asOf})\nDear ${name},\nB/F Arrears/Credit: ${bfText}\n${stmtYear} Billed: GHS ${fmtMoney(annualNum)}\nPaid (${stmtYear}): GHS ${paid}\nBalance Due: ${balance}\nPlease settle with Fin. Registrar. Fraternally, KSJI 500.`
          : `KSJI Commandery No. 500 Statement (${asOf})\nDear ${name},\nAssessed: GHS ${assessed}\nPaid: GHS ${paid}\nBalance Due: ${balance}\nPlease settle with the Fin Registrar. Fraternally, KSJI 500.`,
      };
    }

    case 'meeting_notice': {
      const title = variables.meetingTitle || 'Commandery Monthly Meeting';
      const date = variables.meetingDate || 'Upcoming Meeting';
      const time = variables.meetingTime ? `${variables.meetingTime}` : '';
      const rawLocation = String(variables.meetingLocation || '').trim();
      const location =
        rawLocation && rawLocation.toLowerCase() !== 'commandery hall'
          ? rawLocation
          : 'St. Bernadette School';
      const dateTimeStr = time ? `${date} at ${time}` : date;
      const uniform = variables.uniform ? `\nUniform: ${variables.uniform}.` : '';
      const specialNote = variables.note ? `\nNote: ${variables.note}` : '';
      const mapUrl = variables.mapUrl ? String(variables.mapUrl) : '';
      const address = variables.venueAddress ? ` (${variables.venueAddress})` : '';

      return {
        subject: `Notice of Meeting: ${title} - ${dateTimeStr}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h2 style="color: #800020; margin-top: 0;">${title}</h2>
            <p>Dear <strong>${name}</strong>,</p>
            <p>You are fraternally invited to attend the following Commandery session:</p>
            <ul>
              <li><strong>Date:</strong> ${date}</li>
              ${time ? `<li><strong>Time:</strong> ${time}</li>` : ''}
              <li><strong>Venue:</strong> ${location}${address}</li>
              ${mapUrl ? `<li><strong>Directions:</strong> <a href="${mapUrl}" target="_blank" style="color: #1d4ed8; font-weight: bold;">View on Google Maps</a></li>` : ''}
              ${variables.uniform ? `<li><strong>Uniform:</strong> ${variables.uniform}</li>` : ''}
              ${variables.note ? `<li><strong>Note:</strong> ${variables.note}</li>` : ''}
            </ul>
            <p>Brothers are kindly requested to be punctual.</p>
            <p>Fraternally in St. John,<br/><strong>Registrar</strong><br/>KSJI Commandery No. 500</p>
          </div>
        `,
        text: `KSJI Notice: Dear ${name}, you are invited to ${title} on ${dateTimeStr} at ${location}.${mapUrl ? ` Map: ${mapUrl}.` : ''}${uniform}${specialNote}\nFraternally, KSJI 500.`,
      };
    }

    case 'payment_reminder': {
      const amount = variables.amount || '0.00';
      const dueDate = variables.dueDate || 'N/A';
      return {
        subject: `Payment Reminder - Due ${dueDate}`,
        html: `<p>Dear ${name},</p><p>This is a friendly reminder that your payment of <strong>GHS ${amount}</strong> is due on <strong>${dueDate}</strong>.</p><p>Please contact the Financial Registrar to reconcile.</p><br/><p>Kind regards,<br/>KSJI Commandery No. 500</p>`,
        text: `Dear ${name}, this is a reminder that payment of GHS ${amount} is due on ${dueDate}. Please contact the Financial Registrar. KSJI No. 500.`,
      };
    }

    case 'general':
    default:
      return {
        subject:
          typeof variables.subject === 'string'
            ? variables.subject
            : 'Notice from KSJI Commandery No. 500',
        html: `<p>Dear ${name},</p><div>${variables.content || ''}</div><br/><p>Kind regards,<br/>KSJI Commandery No. 500</p>`,
        text: `Dear ${name},\n\n${variables.content || ''}\n\nKind regards,\nKSJI Commandery No. 500`,
      };
  }
}

export interface ResolvedPreviewResult {
  smsText: string;
  emailSubject: string;
  emailText: string;
  emailHtml: string;
  unresolvedSmsTokens: string[];
  unresolvedEmailTokens: string[];
}

/**
 * Resolves BOTH SMS and Email content for a single recipient using the exact
 * template + variable interpolation order used during server dispatch, and flags
 * any unresolved `{tag}` or `[Placeholder]` strings.
 */
export function resolveRecipientMessage({
  variables,
  templateId,
  customSubject,
  customSmsBody,
  customEmailText,
  customEmailHtml,
}: {
  variables: Record<string, any>;
  templateId?: TemplateId;
  customSubject?: string;
  customSmsBody?: string;
  customEmailText?: string;
  customEmailHtml?: string;
}): ResolvedPreviewResult {
  const rendered = templateId ? renderMessageTemplate(templateId, variables) : null;

  const rawSms = customSmsBody !== undefined ? customSmsBody : rendered?.text || '';
  const rawSubject =
    customSubject !== undefined
      ? customSubject
      : rendered?.subject || 'Commandery Notification';
  const rawEmailText =
    customEmailText !== undefined ? customEmailText : rendered?.text || rawSms;
  const rawEmailHtml =
    customEmailHtml !== undefined
      ? customEmailHtml
      : rendered?.html ||
        `<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #0A1628; border-bottom: 2px solid #C9A84C; padding-bottom: 8px; margin-top: 0;">${rawSubject}</h2>
          <div style="white-space: pre-line;">${rawEmailText}</div>
        </div>`;

  const smsText = interpolateTemplateVariables(rawSms, variables);
  const emailSubject = interpolateTemplateVariables(rawSubject, variables);
  const emailText = interpolateTemplateVariables(rawEmailText, variables);
  const emailHtml = interpolateTemplateVariables(rawEmailHtml, variables);

  const unresolvedSmsTokens = findUnresolvedPlaceholders(smsText);
  const unresolvedEmailTokens = Array.from(
    new Set([
      ...findUnresolvedPlaceholders(emailSubject),
      ...findUnresolvedPlaceholders(emailText),
    ])
  );

  return {
    smsText,
    emailSubject,
    emailText,
    emailHtml,
    unresolvedSmsTokens,
    unresolvedEmailTokens,
  };
}
