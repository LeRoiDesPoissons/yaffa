import { Pipe, PipeTransform } from '@leroidespoissons/yaffa/core';

@Pipe({ name: 'priorityBadge' })
export class PriorityBadgePipe implements PipeTransform {
  transform(value: unknown): string {
    switch (String(value)) {
      case 'high':
        return 'HIGH';
      case 'medium':
        return 'MED';
      case 'low':
        return 'LOW';
      default:
        return String(value ?? '').toUpperCase();
    }
  }
}
