import { Injectable } from '@nestjs/common';
import {
  discoverMetricoolBrands,
  createMetricoolPost,
  findMetricoolPosts,
  readMetricoolPost,
  removeMetricoolPost,
  type MetricoolPayload,
} from './metricool.client';
@Injectable()
export class MetricoolProviderService {
  discover(c: Record<string, unknown>) {
    return discoverMetricoolBrands(c);
  }
  create(c: Record<string, unknown>, b: string, p: MetricoolPayload) {
    return createMetricoolPost(c, b, p);
  }
  read(c: Record<string, unknown>, b: string, id: string) {
    return readMetricoolPost(c, b, id);
  }
  find(c: Record<string, unknown>, b: string, start: string, end: string) {
    return findMetricoolPosts(c, b, start, end);
  }
  remove(c: Record<string, unknown>, b: string, id: string) {
    return removeMetricoolPost(c, b, id);
  }
}
