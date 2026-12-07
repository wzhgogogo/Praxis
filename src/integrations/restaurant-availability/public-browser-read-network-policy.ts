import type { BrowserReadNetworkPolicy } from "../../infrastructure/browser/browser-runtime.js";
import { tableCheckPublicReadNetworkPolicy } from "../tablecheck/tablecheck-public-query.js";
import { tabelogPublicReadNetworkPolicy } from "../tabelog/tabelog-public-query.js";

/** The one guarded browser session may inspect either discovered public source. */
export const restaurantPublicReadNetworkPolicy: BrowserReadNetworkPolicy = {
  startupDocuments: [...(tableCheckPublicReadNetworkPolicy.startupDocuments ?? []), ...(tabelogPublicReadNetworkPolicy.startupDocuments ?? [])],
  documentOrigins: [...tableCheckPublicReadNetworkPolicy.documentOrigins, ...tabelogPublicReadNetworkPolicy.documentOrigins],
  prohibitedPaths: [...(tableCheckPublicReadNetworkPolicy.prohibitedPaths ?? []), ...(tabelogPublicReadNetworkPolicy.prohibitedPaths ?? [])],
  reviewedOnlyPaths: tabelogPublicReadNetworkPolicy.reviewedOnlyPaths ?? [],
  genericPublicRead: true,
  staticResources: [...tableCheckPublicReadNetworkPolicy.staticResources, ...tabelogPublicReadNetworkPolicy.staticResources],
  dynamicReads: [...tableCheckPublicReadNetworkPolicy.dynamicReads, ...tabelogPublicReadNetworkPolicy.dynamicReads],
};
