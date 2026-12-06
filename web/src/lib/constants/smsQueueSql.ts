export const SMS_QUEUE_MIGRATION_SQL = `-- KSJI Commandery #500: Asynchronous SMS Dispatch Queue Table
CREATE TABLE IF NOT EXISTS sms_dispatch_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL,
  batch_label TEXT DEFAULT 'General Broadcast',
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  recipient_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  message_body TEXT NOT NULL,
  template_id TEXT DEFAULT 'general',
  encoding TEXT DEFAULT 'GSM-7' CHECK (encoding IN ('GSM-7', 'UCS-2')),
  segments_count INTEGER NOT NULL DEFAULT 1,
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'dispatched', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  provider_message_id TEXT,
  dispatched_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sms_queue_worker_poll
  ON sms_dispatch_queue(status, scheduled_for ASC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_sms_queue_batch_status
  ON sms_dispatch_queue(batch_id, status);

CREATE INDEX IF NOT EXISTS idx_sms_queue_created_at
  ON sms_dispatch_queue(created_at DESC);

ALTER TABLE sms_dispatch_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Registrars and admins can manage sms_dispatch_queue" ON sms_dispatch_queue;
CREATE POLICY "Registrars and admins can manage sms_dispatch_queue"
  ON sms_dispatch_queue
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('registrar', 'financial_registrar', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('registrar', 'financial_registrar', 'super_admin')
    )
  );`;
