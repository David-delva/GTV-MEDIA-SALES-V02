import { Pool } from 'pg';

export interface DashboardPeriod {
  from: string;
  to: string;
}

export class ExecutiveDashboardRepository {
  constructor(private readonly db: Pool) {}

  async getOverview(period: DashboardPeriod) {
    const params = [period.from, period.to];
    const latestQuotes = `
      SELECT quote_key, status, total_ht, event_at, advertiser_id, assigned_to, reference, company_name, commercial_name
      FROM (
        SELECT DISTINCT ON (q.quote_request_id)
               q.quote_request_id::text AS quote_key,
               q.status::text AS status,
               q.total_ht,
               COALESCE(q.client_decision_at, q.sent_at, qr.submitted_at) AS event_at,
               qr.advertiser_id, qr.assigned_to, qr.reference,
               a.company_name, COALESCE(u.name, 'Non affecté') AS commercial_name
        FROM quote q
        JOIN quote_request qr ON qr.id = q.quote_request_id
        JOIN advertiser a ON a.id = qr.advertiser_id
        LEFT JOIN "user" u ON u.id = qr.assigned_to
        WHERE qr.deleted_at IS NULL
        ORDER BY q.quote_request_id, q.version DESC
      ) legacy_quotes
      UNION ALL
      SELECT
        d.id::text AS quote_key,
        CASE d.status
          WHEN 'ACCEPTE' THEN 'ACCEPTED'
          WHEN 'REFUSE' THEN 'REFUSED'
          WHEN 'ENVOYE' THEN 'SENT'
          ELSE 'DRAFT'
        END AS status,
        d.total_ht,
        COALESCE(d.validated_at, d.document_date::timestamptz, d.created_at) AS event_at,
        d.advertiser_id,
        d.created_by AS assigned_to,
        COALESCE(d.number, 'BROUILLON') AS reference,
        a.company_name,
        COALESCE(u.name, 'Non affecté') AS commercial_name
      FROM sales_document d
      JOIN advertiser a ON a.id = d.advertiser_id AND a.deleted_at IS NULL
      LEFT JOIN "user" u ON u.id = d.created_by
      WHERE d.document_type = 'DEVIS'
        AND d.status <> 'ANNULE'
        AND d.source_quote_id IS NULL
    `;

    const [
      quoteSummary,
      monthlyTrend,
      topClients,
      commercialPerformance,
      quoteStatuses,
      requestSummary,
      projectSummary,
      inventorySummary,
      inventoryBySupport,
    ] = await Promise.all([
      this.db.query(
        `WITH latest_quotes AS (${latestQuotes})
         SELECT
           COALESCE(SUM(total_ht) FILTER (WHERE status = 'ACCEPTED'), 0) AS accepted_amount_ht,
           COALESCE(SUM(total_ht) FILTER (WHERE status = 'SENT'), 0) AS sent_pipeline_ht,
           COUNT(*) FILTER (WHERE status = 'ACCEPTED')::integer AS accepted_quotes,
           COUNT(*) FILTER (WHERE status = 'SENT')::integer AS sent_quotes,
           COUNT(*)::integer AS total_quotes,
           COALESCE((SELECT value #>> '{}' FROM setting WHERE key = 'currency'), 'XAF') AS currency
         FROM latest_quotes
         WHERE event_at::date BETWEEN $1::date AND $2::date`,
        params
      ),
      this.db.query(
        `WITH months AS (
           SELECT generate_series(
             date_trunc('month', $1::date),
             date_trunc('month', $2::date),
             INTERVAL '1 month'
           ) AS month_start
         ),
         latest_quotes AS (${latestQuotes})
         SELECT to_char(months.month_start, 'YYYY-MM') AS month,
                COALESCE(SUM(q.total_ht), 0) AS accepted_amount_ht
         FROM months
         LEFT JOIN latest_quotes q
           ON q.status = 'ACCEPTED'
          AND date_trunc('month', q.event_at) = months.month_start
         GROUP BY months.month_start
         ORDER BY months.month_start`,
        params
      ),
      this.db.query(
        `WITH latest_quotes AS (${latestQuotes})
         SELECT company_name, SUM(total_ht) AS accepted_amount_ht,
                COUNT(*)::integer AS accepted_quotes
         FROM latest_quotes
         WHERE status = 'ACCEPTED'
           AND event_at::date BETWEEN $1::date AND $2::date
         GROUP BY advertiser_id, company_name
         ORDER BY accepted_amount_ht DESC
         LIMIT 8`,
        params
      ),
      this.db.query(
        `WITH latest_quotes AS (${latestQuotes})
         SELECT commercial_name,
                COUNT(*) FILTER (WHERE status IN ('SENT', 'ACCEPTED'))::integer AS sent_quotes,
                COUNT(*) FILTER (WHERE status = 'ACCEPTED')::integer AS accepted_quotes,
                COALESCE(SUM(total_ht) FILTER (WHERE status = 'ACCEPTED'), 0) AS accepted_amount_ht
         FROM latest_quotes
         WHERE event_at::date BETWEEN $1::date AND $2::date
         GROUP BY commercial_name
         ORDER BY accepted_amount_ht DESC, sent_quotes DESC
         LIMIT 10`,
        params
      ),
      this.db.query(
        `WITH latest_quotes AS (${latestQuotes})
         SELECT status, COUNT(*)::integer AS total
         FROM latest_quotes
         WHERE event_at::date BETWEEN $1::date AND $2::date
         GROUP BY status
         ORDER BY total DESC`,
        params
      ),
      this.db.query(
        `SELECT COUNT(*)::integer AS total,
                COUNT(*) FILTER (WHERE status NOT IN ('ACCEPTE','REFUSE','EXPIRE','CLOS'))::integer AS pending
         FROM quote_request
         WHERE deleted_at IS NULL AND submitted_at::date BETWEEN $1::date AND $2::date`,
        params
      ),
      this.db.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'CLOSED_WON')::integer AS won,
           COUNT(*) FILTER (WHERE status = 'CLOSED_LOST')::integer AS lost,
           COUNT(*) FILTER (WHERE status NOT IN ('CLOSED_WON','CLOSED_LOST'))::integer AS open
         FROM project` 
      ),
      this.db.query(
        `SELECT
           COALESCE(SUM(inv.capacity), 0)::integer AS capacity,
           COALESCE(SUM(CASE WHEN inv.status = 'OPEN' THEN inv.capacity ELSE 0 END), 0)::integer AS open_capacity,
           COALESCE(SUM(CASE WHEN inv.status = 'OPEN' THEN COALESCE(reserved.used_units, 0) ELSE 0 END), 0)::integer AS reserved_units,
           COUNT(*) FILTER (WHERE inv.status = 'OPEN')::integer AS open_slots,
           COUNT(*) FILTER (WHERE inv.status = 'CLOSED')::integer AS closed_slots
         FROM ad_inventory_slot inv
         LEFT JOIN LATERAL (
           SELECT COALESCE(SUM(r.quantity), 0)::integer AS used_units
           FROM ad_inventory_reservation r
           WHERE r.inventory_slot_id = inv.id
             AND (r.status = 'CONFIRMED' OR (r.status = 'HELD' AND r.expires_at > NOW()))
         ) reserved ON TRUE
         WHERE inv.service_date BETWEEN $1::date AND $2::date`,
        params
      ),
      this.db.query(
        `SELECT COALESCE(s.label, rcl.channel) AS label,
                SUM(inv.capacity)::integer AS capacity,
                SUM(COALESCE(reserved.used_units, 0))::integer AS reserved_units
         FROM ad_inventory_slot inv
         JOIN rate_card_line rcl ON rcl.id = inv.rate_card_line_id
         LEFT JOIN support s ON s.id = rcl.support_id
         LEFT JOIN LATERAL (
           SELECT COALESCE(SUM(r.quantity), 0)::integer AS used_units
           FROM ad_inventory_reservation r
           WHERE r.inventory_slot_id = inv.id
             AND (r.status = 'CONFIRMED' OR (r.status = 'HELD' AND r.expires_at > NOW()))
         ) reserved ON TRUE
         WHERE inv.status = 'OPEN' AND inv.service_date BETWEEN $1::date AND $2::date
         GROUP BY COALESCE(s.label, rcl.channel)
         ORDER BY capacity DESC`,
        params
      ),
    ]);

    const quotes = quoteSummary.rows[0] ?? {};
    const requests = requestSummary.rows[0] ?? {};
    const projects = projectSummary.rows[0] ?? {};
    const inventory = inventorySummary.rows[0] ?? {};
    const acceptedQuotes = Number(quotes.accepted_quotes ?? 0);
    const sentQuotes = Number(quotes.sent_quotes ?? 0);
    const quoteDenominator = acceptedQuotes + sentQuotes;
    const openCapacity = Number(inventory.open_capacity ?? 0);
    const reservedUnits = Number(inventory.reserved_units ?? 0);

    return {
      period,
      currency: String(quotes.currency ?? 'XAF'),
      kpis: {
        acceptedAmountHT: Number(quotes.accepted_amount_ht ?? 0),
        sentPipelineHT: Number(quotes.sent_pipeline_ht ?? 0),
        acceptedQuotes,
        sentQuotes,
        quoteConversionRate: quoteDenominator > 0 ? Math.round((acceptedQuotes / quoteDenominator) * 1000) / 10 : 0,
        requestsTotal: Number(requests.total ?? 0),
        requestsPending: Number(requests.pending ?? 0),
        projectsWon: Number(projects.won ?? 0),
        projectsOpen: Number(projects.open ?? 0),
        inventoryCapacity: openCapacity,
        inventoryReserved: reservedUnits,
        inventoryAvailable: Math.max(0, openCapacity - reservedUnits),
        inventoryOccupancyRate: openCapacity > 0 ? Math.round((reservedUnits / openCapacity) * 1000) / 10 : 0,
        inventoryOpenSlots: Number(inventory.open_slots ?? 0),
        inventoryClosedSlots: Number(inventory.closed_slots ?? 0),
      },
      monthlyTrend: monthlyTrend.rows.map((row) => ({
        month: row.month as string,
        acceptedAmountHT: Number(row.accepted_amount_ht),
      })),
      topClients: topClients.rows.map((row) => ({
        name: row.company_name as string,
        acceptedAmountHT: Number(row.accepted_amount_ht),
        acceptedQuotes: Number(row.accepted_quotes),
      })),
      commercialPerformance: commercialPerformance.rows.map((row) => ({
        name: row.commercial_name as string,
        sentQuotes: Number(row.sent_quotes),
        acceptedQuotes: Number(row.accepted_quotes),
        acceptedAmountHT: Number(row.accepted_amount_ht),
      })),
      quoteStatuses: quoteStatuses.rows.map((row) => ({
        status: row.status as string,
        count: Number(row.total),
      })),
      inventoryBySupport: inventoryBySupport.rows.map((row) => {
        const capacity = Number(row.capacity);
        const reserved = Number(row.reserved_units);
        return {
          label: row.label as string,
          capacity,
          reserved,
          available: Math.max(0, capacity - reserved),
          occupancyRate: capacity > 0 ? Math.round((reserved / capacity) * 1000) / 10 : 0,
        };
      }),
    };
  }
}
