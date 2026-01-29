/* =========================================================
   UNIFIED BRIDGE - Connects Fleet Flow API ↔ Move Masters OS
   
   Purpose: Let both systems coexist and communicate through Firebase
   
   Translation Layer:
   - Fleet Flow (complex jobs) ↔ Move Masters (simple dispatch view)
   - Shared database, different perspectives
   - Move Masters evolves toward Fleet Flow sophistication over time
   ========================================================= */

import { MoveMastersAPI } from './fleet-flow-api.js';

// ============================================================================
// FIREBASE INITIALIZATION
// ============================================================================

const firebaseConfig = {
  // Your existing movemastersos Firebase config
  apiKey: "YOUR_API_KEY",
  authDomain: "movemastersos.firebaseapp.com",
  projectId: "movemastersos",
  storageBucket: "movemastersos.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

// ============================================================================
// TRANSLATION LAYER - Fleet Flow ↔ Move Masters
// ============================================================================

/**
 * Fleet Flow job → Move Masters dashboard view (simplified)
 */
function translateFleetFlowToMM(fleetFlowJob) {
  // Map Fleet Flow's complex statuses to Move Masters' simple ones
  const statusMap = {
    'SURVEY': 'scheduled',
    'PENDING_APPROVAL': 'scheduled',
    'AWAITING_SIGNATURE': 'scheduled',
    'LOADING': 'scheduled',
    'AWAITING_DISPATCH': 'scheduled',
    'EN_ROUTE_TO_WAREHOUSE': 'scheduled',
    'IN_WAREHOUSE': 'scheduled',
    'AWAITING_WAREHOUSE_DISPATCH': 'scheduled',
    'AWAITING_OUTTAKE': 'scheduled',
    'OUT_FOR_DELIVERY': 'scheduled',
    'PAYMENT_PENDING': 'scheduled',
    'DELIVERY_AWAITING_CLIENT_CONFIRMATION': 'scheduled',
    'DELIVERY_AWAITING_DRIVER_EVIDENCE': 'scheduled',
    'UNLOAD_AUTHORIZED': 'scheduled',
    'COMPLETED': 'completed',
    'CANCELLED': 'cancelled'
  };

  return {
    id: fleetFlowJob.id,
    date: fleetFlowJob.date || new Date().toISOString().split('T')[0],
    customer: fleetFlowJob.customer?.name || fleetFlowJob.customer || 'Customer',
    pickup: fleetFlowJob.pickup?.address || fleetFlowJob.pickup || '',
    dropoff: fleetFlowJob.dropoff?.address || fleetFlowJob.dropoff || '',
    amount: fleetFlowJob.billing?.approvedTotal || fleetFlowJob.amount || 0,
    status: statusMap[fleetFlowJob.status] || 'scheduled',
    notes: fleetFlowJob.notes || '',
    
    // Keep Fleet Flow metadata hidden from UI but available
    _fleetFlowStatus: fleetFlowJob.status,
    _fleetFlowData: {
      inventory: fleetFlowJob.inventory || [],
      billing: fleetFlowJob.billing || {},
      labor: fleetFlowJob.labor || [],
      warehouse: fleetFlowJob.warehouse || {},
      permissions: fleetFlowJob.permissions || {}
    },
    
    createdAt: fleetFlowJob.createdAt || Date.now(),
    updatedAt: fleetFlowJob.updatedAt || Date.now()
  };
}

/**
 * Move Masters dispatch update → Fleet Flow job update
 */
function translateMMToFleetFlow(mmJob, existingFleetFlowJob) {
  // Preserve all Fleet Flow complexity, only update what Move Masters touches
  return {
    ...existingFleetFlowJob,
    
    // Only update fields that Move Masters can change
    customer: mmJob.customer,
    pickup: mmJob.pickup,
    dropoff: mmJob.dropoff,
    notes: mmJob.notes,
    
    // Don't let Move Masters override billing or status
    // (Fleet Flow owns those)
    
    updatedAt: Date.now()
  };
}

// ============================================================================
// DATABASE LAYER - Firebase Operations
// ============================================================================

class UnifiedDatabase {
  
  /**
   * Get all jobs for a specific date (Move Masters view)
   */
  async getJobsForDate(dateStr) {
    try {
      const snapshot = await db.collection('jobs')
        .where('date', '==', dateStr)
        .get();
      
      const jobs = [];
      snapshot.forEach(doc => {
        const fleetFlowJob = doc.data();
        jobs.push(translateFleetFlowToMM(fleetFlowJob));
      });
      
      return jobs;
    } catch (error) {
      console.error('Error loading jobs:', error);
      return [];
    }
  }
  
  /**
   * Get single job (full Fleet Flow data)
   */
  async getJob(jobId) {
    try {
      const doc = await db.collection('jobs').doc(jobId).get();
      if (!doc.exists) return null;
      
      return doc.data();
    } catch (error) {
      console.error('Error loading job:', error);
      return null;
    }
  }
  
  /**
   * Create job from Move Masters (simple) → Fleet Flow (complex)
   */
  async createJob(mmJobData) {
    try {
      // Use Fleet Flow API to create proper job structure
      const jobId = `FLEETFLOW-${Date.now()}`;
      
      const fleetFlowJob = {
        id: jobId,
        date: mmJobData.date,
        status: 'SURVEY', // Fleet Flow initial status
        
        customer: mmJobData.customer,
        pickup: mmJobData.pickup,
        dropoff: mmJobData.dropoff,
        notes: mmJobData.notes,
        
        // Initialize Fleet Flow structures
        inventory: [],
        inventoryTotals: {
          estimatedCubicFeet: 0,
          revisedCubicFeet: 0,
          finalCubicFeet: 0
        },
        billing: {
          basePrice: 0,
          accessorialTotal: 0,
          approvedTotal: mmJobData.amount || 0,
          totalPaid: 0,
          balanceRemaining: mmJobData.amount || 0,
          isPaidInFull: false,
          pricingPhase: 'estimated',
          paymentReceived: false
        },
        labor: [],
        accessorials: {
          longCarryFeet: 0,
          stairs: 0,
          elevator: false,
          bulkyItems: [],
          shuttleRequired: false,
          storageHandling: false
        },
        warehouse: {},
        permissions: {
          driverCanEdit: true,
          clientCanSign: false,
          officeCanAuthorizeUnload: false,
          driverCanUnload: false
        },
        
        communications: [],
        paymentLedger: [],
        
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      
      await db.collection('jobs').doc(jobId).set(fleetFlowJob);
      
      return translateFleetFlowToMM(fleetFlowJob);
      
    } catch (error) {
      console.error('Error creating job:', error);
      throw error;
    }
  }
  
  /**
   * Update job from Move Masters (preserves Fleet Flow data)
   */
  async updateJob(jobId, mmUpdates) {
    try {
      const existingJob = await this.getJob(jobId);
      if (!existingJob) throw new Error('Job not found');
      
      const updates = {
        customer: mmUpdates.customer !== undefined ? mmUpdates.customer : existingJob.customer,
        pickup: mmUpdates.pickup !== undefined ? mmUpdates.pickup : existingJob.pickup,
        dropoff: mmUpdates.dropoff !== undefined ? mmUpdates.dropoff : existingJob.dropoff,
        notes: mmUpdates.notes !== undefined ? mmUpdates.notes : existingJob.notes,
        date: mmUpdates.date !== undefined ? mmUpdates.date : existingJob.date,
        
        // If Move Masters changes amount, update billing.approvedTotal
        ...(mmUpdates.amount !== undefined && {
          'billing.approvedTotal': mmUpdates.amount,
          'billing.balanceRemaining': mmUpdates.amount - (existingJob.billing?.totalPaid || 0)
        }),
        
        updatedAt: Date.now()
      };
      
      await db.collection('jobs').doc(jobId).update(updates);
      
      const updatedJob = await this.getJob(jobId);
      return translateFleetFlowToMM(updatedJob);
      
    } catch (error) {
      console.error('Error updating job:', error);
      throw error;
    }
  }
  
  /**
   * Update job status (Move Masters simple → Fleet Flow complex)
   */
  async updateJobStatus(jobId, mmStatus) {
    try {
      const existingJob = await this.getJob(jobId);
      if (!existingJob) throw new Error('Job not found');
      
      // Map Move Masters status to appropriate Fleet Flow status
      // Keep existing Fleet Flow status if already in progress
      let newFleetFlowStatus = existingJob.status;
      
      if (mmStatus === 'cancelled') {
        newFleetFlowStatus = 'CANCELLED';
      } else if (mmStatus === 'completed') {
        // Only mark completed if Fleet Flow allows it
        if (existingJob.status === 'DELIVERY_AWAITING_DRIVER_EVIDENCE') {
          newFleetFlowStatus = 'COMPLETED';
        }
      }
      // 'scheduled' doesn't override Fleet Flow's detailed statuses
      
      await db.collection('jobs').doc(jobId).update({
        status: newFleetFlowStatus,
        updatedAt: Date.now()
      });
      
      const updatedJob = await this.getJob(jobId);
      return translateFleetFlowToMM(updatedJob);
      
    } catch (error) {
      console.error('Error updating job status:', error);
      throw error;
    }
  }
  
  /**
   * Delete job
   */
  async deleteJob(jobId) {
    try {
      await db.collection('jobs').doc(jobId).delete();
      
      // Also clean up related dispatch assignments
      const dispatchSnapshot = await db.collection('dispatch')
        .where('jobId', '==', jobId)
        .get();
      
      const batch = db.batch();
      dispatchSnapshot.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      
    } catch (error) {
      console.error('Error deleting job:', error);
      throw error;
    }
  }
  
  // ============================================================================
  // DISPATCH OPERATIONS
  // ============================================================================
  
  /**
   * Get dispatch assignments for a date
   */
  async getDispatchForDate(dateStr) {
    try {
      const snapshot = await db.collection('dispatch')
        .where('date', '==', dateStr)
        .get();
      
      const assignments = {};
      snapshot.forEach(doc => {
        const data = doc.data();
        assignments[data.jobId] = {
          driverId: data.driverId || '',
          truckId: data.truckId || '',
          notes: data.notes || '',
          updatedAt: data.updatedAt || Date.now()
        };
      });
      
      return assignments;
      
    } catch (error) {
      console.error('Error loading dispatch:', error);
      return {};
    }
  }
  
  /**
   * Save dispatch assignment
   */
  async saveDispatchAssignment(dateStr, jobId, assignment) {
    try {
      const docId = `${dateStr}_${jobId}`;
      
      await db.collection('dispatch').doc(docId).set({
        date: dateStr,
        jobId: jobId,
        driverId: assignment.driverId || '',
        truckId: assignment.truckId || '',
        notes: assignment.notes || '',
        updatedAt: Date.now()
      });
      
    } catch (error) {
      console.error('Error saving dispatch assignment:', error);
      throw error;
    }
  }
  
  /**
   * Clear all dispatch for a date
   */
  async clearDispatchForDate(dateStr) {
    try {
      const snapshot = await db.collection('dispatch')
        .where('date', '==', dateStr)
        .get();
      
      const batch = db.batch();
      snapshot.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      
    } catch (error) {
      console.error('Error clearing dispatch:', error);
      throw error;
    }
  }
  
  // ============================================================================
  // DRIVERS & TRUCKS
  // ============================================================================
  
  async getDrivers() {
    try {
      const snapshot = await db.collection('drivers').get();
      const drivers = [];
      snapshot.forEach(doc => drivers.push({ id: doc.id, ...doc.data() }));
      return drivers;
    } catch (error) {
      console.error('Error loading drivers:', error);
      return [];
    }
  }
  
  async getTrucks() {
    try {
      const snapshot = await db.collection('trucks').get();
      const trucks = [];
      snapshot.forEach(doc => trucks.push({ id: doc.id, ...doc.data() }));
      return trucks;
    } catch (error) {
      console.error('Error loading trucks:', error);
      return [];
    }
  }
  
  async saveDriver(driver) {
    try {
      if (driver.id) {
        await db.collection('drivers').doc(driver.id).set(driver);
      } else {
        const ref = await db.collection('drivers').add(driver);
        driver.id = ref.id;
      }
      return driver;
    } catch (error) {
      console.error('Error saving driver:', error);
      throw error;
    }
  }
  
  async saveTruck(truck) {
    try {
      if (truck.id) {
        await db.collection('trucks').doc(truck.id).set(truck);
      } else {
        const ref = await db.collection('trucks').add(truck);
        truck.id = ref.id;
      }
      return truck;
    } catch (error) {
      console.error('Error saving truck:', error);
      throw error;
    }
  }
  
  async deleteDriver(driverId) {
    try {
      await db.collection('drivers').doc(driverId).delete();
    } catch (error) {
      console.error('Error deleting driver:', error);
      throw error;
    }
  }
  
  async deleteTruck(truckId) {
    try {
      await db.collection('trucks').doc(truckId).delete();
    } catch (error) {
      console.error('Error deleting truck:', error);
      throw error;
    }
  }
}

// ============================================================================
// EXPORT UNIFIED DATABASE
// ============================================================================

const unifiedDB = new UnifiedDatabase();
window.UnifiedDB = unifiedDB;

// ============================================================================
// MOVE MASTERS ADAPTER - Drop-in replacement for localStorage
// ============================================================================

/**
 * This replaces Move Masters' localStorage calls with Firebase calls
 * Usage in Move Masters OS:
 * 
 * Instead of:
 *   state.jobs = loadArray(LS.jobs)
 * 
 * Use:
 *   state.jobs = await MMAdapter.loadJobs(dateStr)
 */

export const MMAdapter = {
  
  async loadJobsForDate(dateStr) {
    return await unifiedDB.getJobsForDate(dateStr);
  },
  
  async loadDrivers() {
    return await unifiedDB.getDrivers();
  },
  
  async loadTrucks() {
    return await unifiedDB.getTrucks();
  },
  
  async loadDispatch(dateStr) {
    return await unifiedDB.getDispatchForDate(dateStr);
  },
  
  async saveJob(job) {
    if (job.id) {
      return await unifiedDB.updateJob(job.id, job);
    } else {
      return await unifiedDB.createJob(job);
    }
  },
  
  async updateJobStatus(jobId, status) {
    return await unifiedDB.updateJobStatus(jobId, status);
  },
  
  async deleteJob(jobId) {
    return await unifiedDB.deleteJob(jobId);
  },
  
  async saveDispatchAssignment(dateStr, jobId, assignment) {
    return await unifiedDB.saveDispatchAssignment(dateStr, jobId, assignment);
  },
  
  async clearDispatch(dateStr) {
    return await unifiedDB.clearDispatchForDate(dateStr);
  },
  
  async saveDriver(driver) {
    return await unifiedDB.saveDriver(driver);
  },
  
  async saveTruck(truck) {
    return await unifiedDB.saveTruck(truck);
  },
  
  async deleteDriver(driverId) {
    return await unifiedDB.deleteDriver(driverId);
  },
  
  async deleteTruck(truckId) {
    return await unifiedDB.deleteTruck(truckId);
  }
};

// ============================================================================
// FLEET FLOW ADAPTER - For when field app needs dashboard data
// ============================================================================

/**
 * This allows Fleet Flow field app to read dispatch assignments
 * Usage in Fleet Flow:
 * 
 * const assignment = await FFAdapter.getDispatchAssignment(jobId, date)
 */

export const FFAdapter = {
  
  async getDispatchAssignment(jobId, dateStr) {
    const assignments = await unifiedDB.getDispatchForDate(dateStr);
    return assignments[jobId] || null;
  },
  
  async getAssignedDriver(jobId, dateStr) {
    const assignment = await this.getDispatchAssignment(jobId, dateStr);
    if (!assignment || !assignment.driverId) return null;
    
    const drivers = await unifiedDB.getDrivers();
    return drivers.find(d => d.id === assignment.driverId) || null;
  },
  
  async getAssignedTruck(jobId, dateStr) {
    const assignment = await this.getDispatchAssignment(jobId, dateStr);
    if (!assignment || !assignment.truckId) return null;
    
    const trucks = await unifiedDB.getTrucks();
    return trucks.find(t => t.id === assignment.truckId) || null;
  }
};

// ============================================================================
// INITIALIZATION
// ============================================================================

console.log('✅ Unified Bridge loaded');
console.log('📡 Fleet Flow API ↔ Move Masters OS connected');
console.log('🔥 Firebase as shared database');

export default {
  db: unifiedDB,
  MMAdapter,
  FFAdapter
};
