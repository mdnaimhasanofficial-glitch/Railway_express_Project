import { getDatabase } from '../../shared/db/database';

export interface OverviewCounts {
  tripsToday: number;
  paymentExceptions: number;
  refundQueue: number;
  expiringHolds: number;
}

/**
 * docs/06 §13 dashboard widgets over the doc 05 collections — every number
 * is a real count; collections that do not exist yet simply count 0 (no
 * fabricated data). Refund queue = bookings stuck REFUND_PENDING plus
 * failed refund records; expiring holds = PENDING_PAYMENT bookings whose
 * hold expires within the hour (including not-yet-swept ones).
 */
export async function getOverviewCounts(): Promise<OverviewCounts> {
  const db = getDatabase();
  const now = Date.now();
  // serviceDate is a UTC-midnight date (MQ-021), so "today" is the UTC day.
  const startOfToday = new Date(now);
  startOfToday.setUTCHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
  const holdsCutoff = new Date(now + 60 * 60 * 1000);

  const [tripsToday, paymentExceptions, refundPending, refundFailed, expiringHolds] =
    await Promise.all([
      db
        .collection('journeys')
        .countDocuments({ serviceDate: { $gte: startOfToday, $lt: startOfTomorrow } }),
      db
        .collection('payments')
        .countDocuments({ status: { $in: ['UNKNOWN', 'AMOUNT_MISMATCH'] } }),
      db.collection('bookings').countDocuments({ status: 'REFUND_PENDING' }),
      db.collection('refunds').countDocuments({ status: 'FAILED' }),
      db
        .collection('bookings')
        .countDocuments({ status: 'PENDING_PAYMENT', holdExpiresAt: { $lte: holdsCutoff } }),
    ]);

  return {
    tripsToday,
    paymentExceptions,
    refundQueue: refundPending + refundFailed,
    expiringHolds,
  };
}
