# Unofficial bioRxiv MCP server

Find preprints, retrieve version histories and check publication links.

Keep the DOI and version with each result. A preprint and its journal article can differ.

Funder searches retry one temporary network or server failure. The first attempt allows 30 seconds. Both attempts and the retry delay share a 42-second limit. Rate limits and explicit retry instructions are returned to the caller.

## Connect a client

Use Node.js 26 or later. Run these commands in the repository directory.

```sh
npm ci
npm test
```

Replace `/absolute/path/to` with the directory that contains your checkout. Add this entry to your client’s Model Context Protocol (MCP) configuration. The client starts the server over standard input and output.

```json
{
  "mcpServers": {
    "biorxiv": {
      "command": "node",
      "args": [
        "/absolute/path/to/biorxiv-mcp/build/index.js"
      ]
    }
  }
}
```

## Try a request

Select `biorxiv_info` in your MCP client. Pass this JSON as the tool arguments.

```json
{
  "method": "search_preprints",
  "query": "human",
  "date_from": "2025-03-21",
  "date_to": "2025-03-28",
  "limit": 1
}
```

## Use with BioClaw

Set `BIORXIV_MCP_SERVER_PATH` in BioClaw’s `.env` to the absolute path of this checkout. Run `npm run test:literature` from BioClaw to check the [whole suite](https://github.com/DanielTillett/bioclaw/blob/main/docs/servers.md). Prepare the other servers in the suite first.

## Operation reference

The server exposes 1 tool and 7 operations.

### `biorxiv_info`

Pass one of these values in `method`. Use `tools/list` to check the input schema. Each row shows the other fields in one example request. A dash means the example used only `method`.

| Method | Example fields |
| --- | --- |
| `search_preprints` | `query`, `date_from`, `date_to`, `limit` |
| `get_preprint_details` | `doi` |
| `get_categories` | — |
| `search_published_preprints` | `date_from`, `date_to`, `limit` |
| `search_by_funder` | `funder_ror_id`, `date_from`, `date_to`, `limit` |
| `get_content_statistics` | `server`, `interval` |
| `get_usage_statistics` | `interval` |

## Parameters for `biorxiv_info`

Single unified tool with multiple methods accessed via the `method` parameter.

### Methods

#### 1. search_preprints

Search preprints by keywords. Uses client-side filtering over the bioRxiv date-range API (no native keyword search endpoint). Scans up to 300 results across the date range.

```json
{
  "method": "search_preprints",
  "query": "CRISPR gene editing",
  "server": "biorxiv",
  "date_from": "2025-01-01",
  "date_to": "2025-12-31",
  "category": "genetics",
  "limit": 30
}
```

Returns: doi, title, authors, abstract (500 chars), date, category, version, published status.

#### 2. get_preprint_details

Get complete metadata for a specific preprint by DOI, including all versions.

```json
{
  "method": "get_preprint_details",
  "doi": "10.1101/2024.01.15.575123",
  "server": "biorxiv"
}
```

Returns: all versions with doi, title, authors, full abstract, date, category, license, published status.

#### 3. get_categories

List all available subject categories for bioRxiv (27) and medRxiv (51).

```json
{
  "method": "get_categories"
}
```

#### 4. search_published_preprints

Find preprints that have been formally published in peer-reviewed journals.

```json
{
  "method": "search_published_preprints",
  "date_from": "2025-01-01",
  "publisher": "10.1038",
  "server": "biorxiv",
  "limit": 30
}
```

Common publisher DOI prefixes: `10.1038` (Nature), `10.1126` (Science), `10.1016` (Elsevier), `10.1371` (PLOS), `10.7554` (eLife), `10.1073` (PNAS).

#### 5. search_by_funder

Find preprints by funding organization using ROR IDs. Data available from 2025-04-10 onwards.

```json
{
  "method": "search_by_funder",
  "funder_ror_id": "021nxhr62",
  "server": "biorxiv",
  "limit": 30
}
```

Common ROR IDs: `021nxhr62` (NIH), `01cwqze88` (NSF), `02mhbdp94` (European Commission), `029chgv08` (Wellcome Trust), `05a28rw58` (HHMI), `006wxqw41` (MRC).

#### 6. get_content_statistics

Get submission statistics (new papers, revisions, authors).

```json
{
  "method": "get_content_statistics",
  "interval": "m"
}
```

Interval: `"m"` (monthly) or `"y"` (yearly).

#### 7. get_usage_statistics

Get engagement statistics (views, downloads).

```json
{
  "method": "get_usage_statistics",
  "interval": "m",
  "server": "biorxiv"
}
```

## Example requests

Once configured, you can ask Claude:

- "Search bioRxiv for recent CRISPR preprints"
- "Get details for preprint DOI 10.1101/2024.01.15.575123"
- "What bioRxiv categories are available?"
- "Find preprints published in Nature this month"
- "Show NIH-funded preprints in cancer biology"
- "What are the monthly submission statistics for bioRxiv?"
- "Search medRxiv for COVID-19 vaccine preprints"

## Notes

- **Preprints are NOT peer-reviewed** — results should not be cited as established fact
- **Keyword search** is client-side (bioRxiv API only supports date-range browsing), so narrow date ranges improve relevance
- **DOI format**: `10.1101/YYYY.MM.DD.NNNNNN` (bioRxiv prefix is always `10.1101`)
- **Funder data** only available from April 10, 2025 onwards

## Data source

- **Database**: bioRxiv / medRxiv (Cold Spring Harbor Laboratory)
- **Preprints**: 260,000+ across biology and medicine
- **Categories**: 27 bioRxiv + 51 medRxiv subject areas
- **API**: https://api.biorxiv.org/
- **Rate limits**: No published limits, respectful usage encouraged

## License

MIT
