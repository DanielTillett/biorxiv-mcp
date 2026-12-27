#!/usr/bin/env node
import { getFunderPage } from './funder.js';
import { calls, callSignal } from './call-scope.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import axios, { AxiosInstance } from 'axios';

// Hardcoded category lists (bioRxiv API has no endpoint for these)
const BIORXIV_CATEGORIES = [
  'animal-behavior-and-cognition', 'biochemistry', 'bioengineering',
  'bioinformatics', 'biophysics', 'cancer-biology', 'cell-biology',
  'clinical-trials', 'developmental-biology', 'ecology', 'epidemiology',
  'evolutionary-biology', 'genetics', 'genomics', 'immunology',
  'microbiology', 'molecular-biology', 'neuroscience', 'paleontology',
  'pathology', 'pharmacology-and-toxicology', 'physiology',
  'plant-biology', 'scientific-communication-and-education',
  'synthetic-biology', 'systems-biology', 'zoology',
];

const MEDRXIV_CATEGORIES = [
  'addiction-medicine', 'allergy-and-immunology', 'anesthesia',
  'cardiovascular-medicine', 'dentistry-and-oral-medicine', 'dermatology',
  'diabetes-and-endocrinology', 'emergency-medicine', 'epidemiology',
  'forensic-medicine', 'gastroenterology', 'genetic-and-genomic-medicine',
  'geriatric-medicine', 'health-economics', 'health-informatics',
  'health-policy', 'health-systems-and-quality-improvement',
  'hematology', 'hiv-aids', 'infectious-diseases',
  'intensive-care-and-critical-care-medicine', 'medical-education',
  'medical-ethics', 'nephrology', 'neurology', 'nursing',
  'nutrition', 'obstetrics-and-gynecology', 'occupational-and-environmental-health',
  'oncology', 'ophthalmology', 'orthopedics', 'otolaryngology',
  'pain-medicine', 'palliative-medicine', 'pathology', 'pediatrics',
  'pharmacology-and-therapeutics', 'primary-care-research',
  'psychiatry-and-clinical-psychology', 'public-and-global-health',
  'radiology-and-imaging', 'rehabilitation-medicine-and-physical-therapy',
  'respiratory-medicine', 'rheumatology', 'sexual-and-reproductive-health',
  'sports-medicine', 'surgery', 'toxicology', 'transplantation', 'urology',
];

class BioRxivServer {
  private server: Server;
  private api: AxiosInstance;

  constructor() {
    this.server = new Server(
      { name: 'biorxiv-mcp-server', version: '1.0.0' },
      { capabilities: { tools: {} } }
    );

    this.api = axios.create({
      baseURL: 'https://api.biorxiv.org',
      timeout: 30000,
      headers: {
        'User-Agent': 'BioRxiv-MCP-Server/1.0.0',
        'Accept': 'application/json',
      },
    });
    this.api.interceptors.request.use((config) => {
      config.signal = callSignal(config.signal as AbortSignal | undefined);
      return config;
    });

    this.setupToolHandlers();

    this.server.onerror = (error: unknown) => console.error('[MCP Error]', error);
    process.on('SIGINT', async () => {
      await this.server.close();
      process.exit(0);
    });
  }

  private setupToolHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'biorxiv_info',
          description:
            'Unified bioRxiv/medRxiv preprint database access. 260K+ preprints. Methods: ' +
            'search_preprints (keyword search with date range filtering), ' +
            'get_preprint_details (full metadata by DOI), ' +
            'get_categories (list subject categories), ' +
            'search_published_preprints (find preprints published in journals), ' +
            'search_by_funder (find preprints by funding org ROR ID), ' +
            'get_content_statistics (submission stats), ' +
            'get_usage_statistics (views/downloads stats).',
          inputSchema: {
            type: 'object',
            properties: {
              method: {
                type: 'string',
                enum: [
                  'search_preprints',
                  'get_preprint_details',
                  'get_categories',
                  'search_published_preprints',
                  'search_by_funder',
                  'get_content_statistics',
                  'get_usage_statistics',
                ],
                description: 'The bioRxiv operation to perform.',
              },
              query: {
                type: 'string',
                description: 'Keywords for search_preprints, or a title/abstract phrase within the requested page of published preprints.',
              },
              doi: {
                type: 'string',
                description: 'Preprint DOI e.g. "10.1101/2024.01.15.575123" (for get_preprint_details)',
              },
              server: {
                type: 'string',
                enum: ['biorxiv', 'medrxiv'],
                description: 'Which server to query (default "biorxiv")',
              },
              date_from: {
                type: 'string',
                description: 'Start date YYYY-MM-DD (optional)',
              },
              date_to: {
                type: 'string',
                description: 'End date YYYY-MM-DD (optional, defaults to today)',
              },
              category: {
                type: 'string',
                description: 'Subject category filter (optional)',
              },
              publisher: {
                type: 'string',
                description: 'Publisher DOI prefix e.g. "10.1038" for Nature (for search_published_preprints)',
              },
              funder_ror_id: {
                type: 'string',
                description: 'ROR ID e.g. "021nxhr62" for NIH (for search_by_funder)',
              },
              interval: {
                type: 'string',
                description: 'Time interval for stats: "m" (monthly) or "y" (yearly)',
              },
              cursor: {
                type: 'integer', minimum: 0,
                description: 'Pagination offset (default 0)',
              },
              limit: {
                type: 'integer', minimum: 1, maximum: 100,
                description: 'Maximum results to return (default 30)',
              },
            },
            required: ['method'],
          },
        },
      ],
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request: unknown, extra) => calls.run(extra.signal, async () => {
      const req = request as { params: { name: string; arguments?: Record<string, unknown> } };
      const { name, arguments: args } = req.params;

      if (name !== 'biorxiv_info') {
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
      }

      const a = (args || {}) as Record<string, unknown>;
      if (!a.method || typeof a.method !== 'string') {
        throw new McpError(ErrorCode.InvalidParams, '"method" parameter is required');
      }

      try {
        this.validate(a);
        switch (a.method) {
          case 'search_preprints':
            return await this.searchPreprints(a);
          case 'get_preprint_details':
            return await this.getPreprint(a);
          case 'get_categories':
            return this.getCategories();
          case 'search_published_preprints':
            return await this.searchPublished(a);
          case 'search_by_funder':
            return await this.searchByFunder(a);
          case 'get_content_statistics':
            return await this.getContentStats(a);
          case 'get_usage_statistics':
            return await this.getUsageStats(a);
          default:
            throw new McpError(ErrorCode.MethodNotFound, `Unknown method: ${a.method}`);
        }
      } catch (error) {
        if (error instanceof McpError) throw error;
        return {
          content: [
            {
              type: 'text' as const,
              text: `Error in ${a.method}: ${error instanceof Error ? error.message : 'Unknown error'}`,
            },
          ],
          isError: true,
        };
      }
    }));
  }

  private ok(data: unknown) {
    return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private daysAgo(n: number, end = this.today()): string {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  }

  // ---------------------------------------------------------------------------
  private validate(args: Record<string, unknown>) {
    for (const [key, values] of Object.entries({ server: ['biorxiv', 'medrxiv'], interval: ['y', 'm'] })) {
      if (args[key] !== undefined && !values.includes(args[key] as string)) throw new Error('Invalid ' + key);
    }
    for (const key of ['date_from', 'date_to']) {
      const date = args[key];
      if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) {
        throw new Error('Invalid ' + key);
      }
    }
    if (args.date_from && String(args.date_from) > String(args.date_to ?? this.today())) throw new Error('Invalid date range');
    for (const [key, value] of Object.entries(args)) {
      if (['limit', 'cursor'].includes(key)) {
        if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
            (key === 'limit' ? value < 1 || value > 100 : value < 0)) throw new Error('Invalid ' + key);
      } else if (typeof value !== 'string' || !value.trim()) {
        throw new Error('Expected non-empty text for ' + key);
      }
    }
  }

  private collection(data: any, stats = false): any[] {
    const message = data?.messages?.[0] ?? data?.messages;
    if (message?.status && message.status !== 'ok') {
      if (/^no (posts|articles|results) found$/i.test(message.status) &&
          Array.isArray(data.collection) && data.collection.length === 0) return [];
      throw new Error('bioRxiv: ' + message.status);
    }
    const rows = data?.collection ?? (stats && Object.entries(data ?? {}).find(
      ([key, value]) => /statistics/i.test(key) && Array.isArray(value)
    )?.[1]);
    if (!Array.isArray(rows)) throw new Error('Invalid bioRxiv response');
    return rows;
  }

  private async searchPreprints(args: Record<string, unknown>) {
    const query = args.query as string;
    if (!query) throw new McpError(ErrorCode.InvalidParams, '"query" is required for search_preprints');

    const srv = (args.server as string) || 'biorxiv';
    const dateFrom = (args.date_from as string) || undefined;
    const dateTo = (args.date_to as string) || undefined;
    const category = args.category as string | undefined;
    const limit = (args.limit as number) || 30;

    // Europe PMC does not expose the native preprint category.
    if (!category) {
      try {
        const { results, truncated } = await this.searchViaEuropePMC(query, srv, limit, dateFrom, dateTo);
        return this.ok({
          query, server: srv, source: 'Europe PMC',
          date_range: { from: dateFrom || 'all', to: dateTo || 'today' },
          category: null, truncated, count: results.length, preprints: results,
        });
      } catch (error) {
        if (!axios.isAxiosError(error)) throw error;
        console.error('[bioRxiv] Europe PMC unavailable, trying native search');
      }
    }

    const end = dateTo || this.today();
    return this.searchPreprintsLegacy(query, srv, dateFrom || this.daysAgo(30, end), end, category, limit);
  }

  private async searchViaEuropePMC(
    query: string,
    server: string,
    limit: number,
    dateFrom?: string,
    dateTo?: string,
  ) {
    // Build EuropePMC query: keyword + preprint source + publisher filter
    const publisher = server === 'medrxiv' ? 'medRxiv' : 'bioRxiv';
    let epQuery = `(${query}) AND (SRC:PPR AND PUBLISHER:"${publisher}")`;

    // Add date filter if specified
    if (dateFrom || dateTo) {
      const from = dateFrom || '2000-01-01';
      const to = dateTo || this.today();
      epQuery += ` AND (FIRST_PDATE:[${from} TO ${to}])`;
    }

    const pageSize = Math.min(limit, 100);
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search`
      + `?query=${encodeURIComponent(epQuery)}`
      + `&format=json&pageSize=${pageSize}&resultType=core`;

    const resp = await axios.get(url, { signal: callSignal(), timeout: 15000 });
    const results = resp.data?.resultList?.result;
    if (!Array.isArray(results) || (!results.length && Number(resp.data.hitCount) > 0)) throw new Error('Invalid Europe PMC response');

    const preprints = results.slice(0, limit).map((r: any) => ({
      doi: r.doi || '',
      title: (r.title || '').replace(/<\/?[^>]+>/g, ''),  // Strip HTML tags
      authors: r.authorString || '',
      date: r.firstPublicationDate || '',
      category: null,
      abstract: ((r.abstractText || '').replace(/<\/?[^>]+>/g, '')).slice(0, 500),
      version: r.version ?? null,
      author_corresponding: null,
      author_corresponding_institution: null,
      published: null,
      europepmc_id: r.id || '',
    }));
    return {
      results: preprints,
      truncated: Number(resp.data.hitCount ?? results.length) > preprints.length,
    };
  }

  private async searchPreprintsLegacy(
    query: string, srv: string, dateFrom: string, dateTo: string,
    category: string | undefined, limit: number
  ) {
    const queryLower = query.toLowerCase();
    const matched: any[] = [];
    const maxPages = 3;
    const normalise = (name: string) => name.toLowerCase().replace(/[-_\s]+/g, '_');
    let cursor = 0;
    let truncated = false;

    for (let page = 0; page < maxPages; page++) {
      const resp = await this.api.get(
        ['/details', srv, dateFrom, dateTo, cursor, 'json'].join('/'),
        { params: category ? { category: normalise(category) } : {} }
      );

      const collection = this.collection(resp.data);
      if (collection.length === 0) {
        truncated = false;
        break;
      }
      const total = Number(resp.data.messages?.[0]?.total);
      const pageEnd = cursor + collection.length;
      const morePages = Number.isFinite(total) ? pageEnd < total : collection.length >= 100;

      for (const [index, p] of collection.entries()) {
        const titleMatch = (p.title || '').toLowerCase().includes(queryLower);
        const abstractMatch = (p.abstract || '').toLowerCase().includes(queryLower);
        const categoryMatch = !category || normalise(p.category || '') === normalise(category);

        if ((titleMatch || abstractMatch) && categoryMatch) {
          matched.push({
            doi: p.doi,
            title: p.title,
            authors: p.authors,
            date: p.date,
            category: p.category,
            abstract: (p.abstract || '').slice(0, 500),
            version: p.version,
            author_corresponding: p.author_corresponding,
            author_corresponding_institution: p.author_corresponding_institution,
            published: p.published || null,
          });
          if (matched.length >= limit) {
            truncated = morePages || index + 1 < collection.length;
            break;
          }
        }
      }

      if (matched.length >= limit) break;
      cursor = pageEnd;
      truncated = morePages;
      if (!morePages) break;
    }

    return this.ok({
      query,
      server: srv,
      date_range: { from: dateFrom, to: dateTo },
      category: category || null,
      source: 'native title/abstract substring search',
      truncated,
      count: matched.length,
      preprints: matched,
    });
  }

  // ---------------------------------------------------------------------------
  // get_preprint_details
  // ---------------------------------------------------------------------------
  private async getPreprint(args: Record<string, unknown>) {
    const doi = (args.doi as string | undefined)?.trim().replace(/^https?:\/\/doi\.org\//i, '');
    if (doi && !/^10\.\d{4,9}\/[\w.-]+$/.test(doi)) throw new Error('Invalid preprint DOI');
    if (!doi) throw new McpError(ErrorCode.InvalidParams, '"doi" is required for get_preprint_details');

    const srv = (args.server as string) || 'biorxiv';
    const resp = await this.api.get(`/details/${srv}/${doi}/na/json`);
    const collection = this.collection(resp.data);

    if (collection.length === 0) {
      throw new Error('Preprint not found');
    }

    // Return all versions
    const versions = collection.map((v: any) => ({
      doi: v.doi,
      title: v.title,
      authors: v.authors,
      abstract: v.abstract,
      date: v.date,
      category: v.category,
      version: v.version,
      type: v.type,
      license: v.license,
      jatsxml: v.jatsxml,
      author_corresponding: v.author_corresponding,
      author_corresponding_institution: v.author_corresponding_institution,
      published: v.published || null,
    }));

    return this.ok({
      doi,
      server: srv,
      version_count: versions.length,
      versions,
    });
  }

  // ---------------------------------------------------------------------------
  // get_categories
  // ---------------------------------------------------------------------------
  private getCategories() {
    return this.ok({
      biorxiv: { count: BIORXIV_CATEGORIES.length, categories: BIORXIV_CATEGORIES },
      medrxiv: { count: MEDRXIV_CATEGORIES.length, categories: MEDRXIV_CATEGORIES },
    });
  }

  // ---------------------------------------------------------------------------
  // search_published_preprints
  // ---------------------------------------------------------------------------
  private async searchPublished(args: Record<string, unknown>) {
    const srv = (args.server as string) || 'biorxiv';
    const dateTo = (args.date_to as string) || this.today();
    const dateFrom = (args.date_from as string) || this.daysAgo(30, dateTo);
    const publisher = args.publisher as string | undefined;
    const query = (args.query as string | undefined)?.trim().toLowerCase();
    const limit = (args.limit as number) || 30;
    const cursor = (args.cursor as number) || 0;

    const resp = await this.api.get(
      `/pubs/${srv}/${dateFrom}/${dateTo}/${cursor}/json`
    );

    let collection = this.collection(resp.data);

    if (query) {
      collection = collection.filter((p: any) =>
        [p.preprint_title, p.title, p.preprint_abstract].some(value =>
          typeof value === 'string' && value.toLowerCase().includes(query)));
    }

    // Client-side publisher filter
    if (publisher) {
      collection = collection.filter(
        (p: any) => (p.published_doi || '').startsWith(publisher.replace(/\/$/, '') + '/')
      );
    }

    const results = collection.slice(0, limit).map((p: any) => ({
      biorxiv_doi: p.biorxiv_doi || p.doi,
      published_doi: p.published_doi,
      preprint_title: p.preprint_title || p.title,
      preprint_category: p.preprint_category || p.category,
      preprint_date: p.preprint_date || p.date,
      published_date: p.published_date,
      published_citation_count: p.published_citation_count,
    }));

    return this.ok({
      server: srv,
      date_range: { from: dateFrom, to: dateTo },
      publisher: publisher || null,
      cursor,
      count: results.length,
      publications: results,
    });
  }

  // ---------------------------------------------------------------------------
  // search_by_funder
  // ---------------------------------------------------------------------------
  private async searchByFunder(args: Record<string, unknown>) {
    const rorId = (args.funder_ror_id as string | undefined)?.replace(/^https?:\/\/ror\.org\//i, '');
    if (rorId && !/^0[a-z0-9]{6}\d{2}$/.test(rorId)) throw new Error('Invalid ROR identifier');
    if (!rorId) throw new McpError(ErrorCode.InvalidParams, '"funder_ror_id" is required for search_by_funder');

    const srv = (args.server as string) || 'biorxiv';
    const dateFrom = (args.date_from as string) || '2025-04-10'; // Data only from 2025-04-10+
    const dateTo = (args.date_to as string) || this.today();
    const cursor = (args.cursor as number) || 0;
    const limit = (args.limit as number) || 30;

    const resp = await getFunderPage(
      this.api,
      `/funder/${srv}/${dateFrom}/${dateTo}/${rorId}/${cursor}/json`
    );

    const collection = this.collection(resp.data).slice(0, limit).map((p: any) => ({
      doi: p.doi,
      title: p.title,
      authors: p.authors,
      date: p.date,
      category: p.category,
      abstract: (p.abstract || '').slice(0, 500),
      published: p.published || null,
    }));

    return this.ok({
      funder_ror_id: rorId,
      server: srv,
      date_range: { from: dateFrom, to: dateTo },
      count: collection.length,
      preprints: collection,
    });
  }

  // ---------------------------------------------------------------------------
  // get_content_statistics
  // ---------------------------------------------------------------------------
  private async getContentStats(args: Record<string, unknown>) {
    const interval = (args.interval as string) || 'm';

    const resp = await this.api.get(`/sum/${interval}`);
    const collection = this.collection(resp.data, true);

    return this.ok({
      interval: interval === 'y' ? 'yearly' : 'monthly',
      count: collection.length,
      statistics: collection,
    });
  }

  // ---------------------------------------------------------------------------
  // get_usage_statistics
  // ---------------------------------------------------------------------------
  private async getUsageStats(args: Record<string, unknown>) {
    const interval = (args.interval as string) || 'm';
    const srv = (args.server as string) || 'biorxiv';

    const resp = await this.api.get(`/usage/${interval}/${srv}`);
    const collection = this.collection(resp.data, true);

    return this.ok({
      interval: interval === 'y' ? 'yearly' : 'monthly',
      server: srv,
      count: collection.length,
      statistics: collection,
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('bioRxiv MCP server running on stdio');
  }
}

const server = new BioRxivServer();
server.run().catch(console.error);
