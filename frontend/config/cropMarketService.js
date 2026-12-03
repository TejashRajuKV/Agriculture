import { api } from '../utils/apiClient.js';

export const loadMarketPrices = async () => {
  const { data: crops } = await api('/market/crops', { anonymous: true });
  return Promise.all(crops.map(async (crop) => {
    const { data } = await api(`/market/crop/${encodeURIComponent(crop)}`, { anonymous: true });
    return data;
  }));
};
