import { PublicVisitorRepository, VisitorSubmission } from './PublicVisitorRepository';

describe('PublicVisitorRepository portal submissions', () => {
  test('attaches an authenticated quote request to the existing client contact without an OTP challenge', async () => {
    const advertiserId = '10000000-0000-4000-8000-000000000001';
    const contactId = '20000000-0000-4000-8000-000000000001';
    const requestId = '30000000-0000-4000-8000-000000000001';
    const query = jest.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT c.id AS contact_id')) {
        return { rows: [{ advertiser_id: advertiserId, contact_id: contactId }] };
      }
      if (sql.includes('INSERT INTO quote_request')) return { rows: [{ id: requestId }] };
      return { rows: [] };
    });
    const client = { query, release: jest.fn() };
    const db = { connect: jest.fn().mockResolvedValue(client) };
    const submission: VisitorSubmission = {
      rateCardId: null,
      brief: {
        objective: 'NOTORIETE',
        targetSegment: null,
        budgetHT: null,
        periodStart: null,
        periodEnd: null,
        sectorCode: null,
      },
      contact: {
        companyName: 'Client',
        fullName: 'Client Contact',
        firstName: 'Client',
        lastName: 'Contact',
        email: 'client@example.com',
        phone: null,
        city: null,
        consentMarketing: false,
        saveProfile: true,
      },
      selections: [],
      message: null,
    };

    const result = await new PublicVisitorRepository(db as never).submit(submission, 'CLIENT@example.com');

    expect(result.reference).toMatch(/^GTV-\d{4}-[A-Z0-9]{8}$/);
    const contactLookup = query.mock.calls.find(([sql]) => String(sql).includes('SELECT c.id AS contact_id'));
    expect(contactLookup?.[0]).not.toContain('is_visitor_profile = TRUE');
    expect(contactLookup?.[0]).toContain('c.is_visitor_profile ASC');
    expect(contactLookup?.[1]).toEqual(['client@example.com']);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('visitor_email_challenge'))).toBe(false);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO quote_request'),
      expect.arrayContaining([advertiserId, contactId])
    );
    expect(client.release).toHaveBeenCalled();
  });
});
