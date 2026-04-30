/**
 * NodeChangePolicy — PR 7b (가이드 §10.3).
 *
 * 대량 nodeChanges 이벤트(페이지 전환 등 수천 changes)에서도 핵심 이벤트는 누락 없이 처리.
 *
 * 분류 정책:
 * - CREATE (Connector): seed paste 감지 후보
 * - DELETE (Connector): font cache cleanup
 * - PROPERTY_CHANGE (Connector): label sync 후보
 * - 그 외: skip
 *
 * `truncated` 플래그는 200+ 변경량에서 분류 자체가 비싸지 않은지 모니터링용 (현재 사용 X).
 */

export interface PropertyChangedConnector {
  node: ConnectorNode;
  properties: readonly string[];
}

export interface NodeChangePlan {
  createdConnectors: ConnectorNode[];
  deletedConnectorIds: string[];
  propertyChangedConnectors: PropertyChangedConnector[];
  truncated: boolean;
}

const TRUNCATION_THRESHOLD = 200;

export function planNodeChanges(event: NodeChangeEvent): NodeChangePlan {
  const plan: NodeChangePlan = {
    createdConnectors: [],
    deletedConnectorIds: [],
    propertyChangedConnectors: [],
    truncated: event.nodeChanges.length > TRUNCATION_THRESHOLD,
  };

  for (const change of event.nodeChanges) {
    const node = (change as { node?: BaseNode | null }).node;

    if (change.type === 'DELETE') {
      if (node && node.type === 'CONNECTOR') {
        plan.deletedConnectorIds.push(node.id);
      }
      continue;
    }

    if (!node || node.removed || node.type !== 'CONNECTOR') continue;

    if (change.type === 'CREATE') {
      plan.createdConnectors.push(node as ConnectorNode);
      continue;
    }

    if (change.type === 'PROPERTY_CHANGE') {
      const properties = (change as { properties?: readonly string[] }).properties ?? [];
      plan.propertyChangedConnectors.push({
        node: node as ConnectorNode,
        properties,
      });
    }
  }

  return plan;
}
