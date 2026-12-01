import catalog from '../../backend/app/aleks_tool_catalog.json' with { type: 'json' };

export const visualToolCatalog: Readonly<Record<string, {
  label: string;
  symbol: string;
  hint: string;
}>> = catalog;
