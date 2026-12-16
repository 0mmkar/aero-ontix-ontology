export const CHANNEL_PLAIN_META: Record<
  string,
  { plainName: string; plainRole: string; shortTag: string }
> = {
  ERP_INVENTORY: {
    plainName: 'Warehouse & Stock',
    plainRole: 'Quarantines bad parts & reserves clean backup stock',
    shortTag: 'Inventory',
  },
  FLIGHT_OPS: {
    plainName: 'Flight Dispatch',
    plainRole: 'Grounds unsafe planes before passengers board',
    shortTag: 'Dispatch',
  },
  MAINT_EXECUTION: {
    plainName: 'Maintenance Crew',
    plainRole: 'Creates repair ticket & swaps in clean replacement part',
    shortTag: 'Repair Crew',
  },
  SUPPLY_CHAIN: {
    plainName: 'Parts Suppliers',
    plainRole: 'Alerts manufacturer & orders urgent replacement',
    shortTag: 'Suppliers',
  },
  REGULATORY_QA: {
    plainName: 'Aviation Safety (FAA)',
    plainRole: 'Revokes bad safety tag & files safety report',
    shortTag: 'Safety QA',
  },
  CREW_COMMS: {
    plainName: 'Pilot & Ops Alerts',
    plainRole: 'Notifies pilots & control bridge of clearance',
    shortTag: 'Crew Alerts',
  },
};

export function humanizeStatus(status: string): string {
  switch (status) {
    case 'SERVICEABLE':
      return 'Healthy';
    case 'AIRWORTHY':
      return 'Safe to Fly';
    case 'MAINTENANCE_CHECK':
      return 'In Service Check';
    case 'AOG_HOLD':
      return 'Grounded (Safety Hold)';
    case 'QUARANTINED':
      return 'Locked in Quarantine';
    case 'RECALLED':
      return 'Recalled (Unsafe)';
    case 'NON_CONFORMING':
      return 'Faulty / Failed Check';
    case 'RESERVED_AOG':
      return 'Reserved Replacement';
    case 'VIOLATION':
      return 'Rule Violation!';
    case 'INCIDENT_ACTIVE':
      return 'Active Error';
    case 'RELEASED':
      return 'Approved Batch';
    case 'VALID':
      return 'Verified';
    case 'INVALID':
      return 'Revoked / Invalid';
    case 'OPEN':
      return 'Open Ticket';
    case 'PAUSED_DEFECT':
      return 'Paused (Bad Part)';
    case 'SWAP_COMPLETED':
      return 'Repair Completed';
    case 'NOMINAL':
      return 'Ready';
    case 'ALERT_PENDING':
      return 'Alert Received';
    case 'MITIGATED_SYNCED':
    case 'COMPLETED':
      return 'Updated & Fixed';
    case 'EXECUTING':
      return 'Fixing Now...';
    case 'AWAITING_APPROVAL':
      return 'Waiting Approval';
    case 'QUEUED':
      return 'Queued';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function humanizeNodeType(type: string): string {
  switch (type) {
    case 'SparePart':
      return 'Spare Part';
    case 'PartLot':
      return 'Manufacturing Batch';
    case 'Certificate':
      return 'Safety Tag';
    case 'Supplier':
      return 'Manufacturer';
    case 'Aircraft':
      return 'Aircraft';
    case 'FlightSchedule':
      return 'Upcoming Flight';
    case 'Station':
      return 'Airport Hangar';
    case 'WorkOrder':
      return 'Repair Ticket';
    case 'Channel':
      return 'Connected System';
    case 'ErrorIncident':
      return 'Detected Error';
    default:
      return type;
  }
}
