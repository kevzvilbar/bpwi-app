export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type AppRole = 'admin' | 'scheduler' | 'manager' | 'operator' | 'viewer';

export type OrgChartMetaJson = {
  title?: string;
  subtitle?: string;
  legend1?: string;
  legend2?: string;
};

export type ChangeRequestOriginalStateJson = {
  shift_type_id?: string | null;
  area_code_id?: string | null;
  standby_type?: string | null;
  title?: string | null;
  status?: string | null;
  scheduled_date?: string | null;
  assigned_operator_ids?: string[] | null;
  leave_code?: string | null;
  start_date?: string | null;
  end_date?: string | null;
};

export type AccomplishmentEntryJson = {
  id: string;
  source_activity_id?: string | null;
  column_id: string | null;
  others_specify: string;
  location_project: string;
  location_ph: string;
  location_blk: string;
  location_lot: string;
  time_started: string;
  time_finished: string;
  remarks: string;
};

export type Database = {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          timezone: string;
          app_title: string;
          org_chart_meta: OrgChartMetaJson | Json | null;
          allowed_signup_domains: string[];
        };
        Insert: {
          id?: string;
          name: string;
          timezone?: string;
          app_title?: string;
          org_chart_meta?: OrgChartMetaJson | Json | null;
          allowed_signup_domains?: string[];
        };
        Update: {
          id?: string;
          name?: string;
          timezone?: string;
          app_title?: string;
          org_chart_meta?: OrgChartMetaJson | Json | null;
          allowed_signup_domains?: string[];
        };
        Relationships: [];
      };
      user_profiles: {
        Row: {
          id: string;
          organization_id: string;
          full_name: string | null;
          phone_number: string | null;
          role: AppRole;
          is_active: boolean;
          operator_id: string | null;
          job_title: string | null;
          can_approve: boolean;
        };
        Insert: {
          id: string;
          organization_id: string;
          full_name?: string | null;
          phone_number?: string | null;
          role?: AppRole;
          is_active?: boolean;
          operator_id?: string | null;
          job_title?: string | null;
          can_approve?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          full_name?: string | null;
          phone_number?: string | null;
          role?: AppRole;
          is_active?: boolean;
          operator_id?: string | null;
          job_title?: string | null;
          can_approve?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'user_profiles_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      user_signatures: {
        Row: {
          user_id: string;
          signature_data: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          signature_data?: string | null;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          signature_data?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      operators: {
        Row: {
          id: string;
          organization_id: string;
          legacy_key: string | null;
          employee_code: string | null;
          full_name: string;
          phone_number: string | null;
          position: string | null;
          default_station: string | null;
          sort_order: number;
          is_active: boolean;
          department_head_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          legacy_key?: string | null;
          employee_code?: string | null;
          full_name: string;
          phone_number?: string | null;
          position?: string | null;
          default_station?: string | null;
          sort_order?: number;
          is_active?: boolean;
          department_head_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          legacy_key?: string | null;
          employee_code?: string | null;
          full_name?: string;
          phone_number?: string | null;
          position?: string | null;
          default_station?: string | null;
          sort_order?: number;
          is_active?: boolean;
          department_head_id?: string | null;
        };
        Relationships: [];
      };
      shift_types: {
        Row: {
          id: string;
          organization_id: string;
          legacy_key: string | null;
          code: string;
          description: string | null;
          start_time: string | null;
          end_time: string | null;
          duration_hours: number;
          is_off: boolean;
          background_color: string;
          text_color: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          legacy_key?: string | null;
          code: string;
          description?: string | null;
          start_time?: string | null;
          end_time?: string | null;
          duration_hours?: number;
          is_off?: boolean;
          background_color?: string;
          text_color?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          legacy_key?: string | null;
          code?: string;
          description?: string | null;
          start_time?: string | null;
          end_time?: string | null;
          duration_hours?: number;
          is_off?: boolean;
          background_color?: string;
          text_color?: string;
        };
        Relationships: [];
      };
      area_codes: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          name: string | null;
          category: 'station' | 'leave' | 'holiday' | 'rest';
          background_color: string;
          text_color: string;
          sub_sites: string[];
        };
        Insert: {
          id?: string;
          organization_id: string;
          code: string;
          name?: string | null;
          category?: 'station' | 'leave' | 'holiday' | 'rest';
          background_color?: string;
          text_color?: string;
          sub_sites?: string[];
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string;
          name?: string | null;
          category?: 'station' | 'leave' | 'holiday' | 'rest';
          background_color?: string;
          text_color?: string;
          sub_sites?: string[];
        };
        Relationships: [];
      };
      schedule_assignments: {
        Row: {
          id: string;
          organization_id: string;
          operator_id: string;
          schedule_date: string;
          shift_type_id: string | null;
          area_code_id: string | null;
          notes: string | null;
          created_by: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          operator_id: string;
          schedule_date: string;
          shift_type_id?: string | null;
          area_code_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          operator_id?: string;
          schedule_date?: string;
          shift_type_id?: string | null;
          area_code_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      standby_assignments: {
        Row: {
          id: string;
          organization_id: string;
          operator_id: string;
          schedule_date: string;
          standby_type: string;
          status: string;
          notes: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          operator_id: string;
          schedule_date: string;
          standby_type?: string;
          status?: string;
          notes?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          operator_id?: string;
          schedule_date?: string;
          standby_type?: string;
          status?: string;
          notes?: string | null;
        };
        Relationships: [];
      };
      leave_records: {
        Row: {
          id: string;
          organization_id: string;
          operator_id: string;
          leave_code: string;
          start_date: string;
          end_date: string;
          status: string;
          remarks: string | null;
          approved_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          operator_id: string;
          leave_code: string;
          start_date: string;
          end_date: string;
          status?: string;
          remarks?: string | null;
          approved_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          operator_id?: string;
          leave_code?: string;
          start_date?: string;
          end_date?: string;
          status?: string;
          remarks?: string | null;
          approved_by?: string | null;
        };
        Relationships: [];
      };
      pm_tasks: {
        Row: {
          id: string;
          organization_id: string;
          legacy_key: string | null;
          activity_type: string;
          title: string;
          locations: string[];
          asset: string | null;
          assigned_operator_ids: string[];
          completed_by_operator_ids: string[];
          scheduled_date: string;
          status: 'planned' | 'done' | 'postponed';
          completed_at: string | null;
          remarks: string | null;
          completed_genset_id: string | null;
          completed_genset_assigned_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          legacy_key?: string | null;
          activity_type: string;
          title: string;
          locations?: string[];
          asset?: string | null;
          assigned_operator_ids?: string[];
          completed_by_operator_ids?: string[];
          scheduled_date: string;
          status?: 'planned' | 'done' | 'postponed';
          completed_at?: string | null;
          remarks?: string | null;
          completed_genset_id?: string | null;
          completed_genset_assigned_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          legacy_key?: string | null;
          activity_type?: string;
          title?: string;
          locations?: string[];
          asset?: string | null;
          assigned_operator_ids?: string[];
          completed_by_operator_ids?: string[];
          scheduled_date?: string;
          status?: 'planned' | 'done' | 'postponed';
          completed_at?: string | null;
          remarks?: string | null;
          completed_genset_id?: string | null;
          completed_genset_assigned_at?: string | null;
        };
        Relationships: [];
      };
      pm_task_locations: {
        Row: {
          organization_id: string;
          pm_task_id: string;
          location_id: string;
          sort_order: number;
        };
        Insert: {
          organization_id: string;
          pm_task_id: string;
          location_id: string;
          sort_order?: number;
        };
        Update: {
          organization_id?: string;
          pm_task_id?: string;
          location_id?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      pm_activity_types: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          label: string;
          short_label: string;
          color: string;
          sort_order: number;
        };
        Insert: {
          id?: string;
          organization_id: string;
          code: string;
          label: string;
          short_label: string;
          color?: string;
          sort_order?: number;
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string;
          label?: string;
          short_label?: string;
          color?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      pm_locations: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          sort_order: number;
          parent_id: string | null;
          area_code: string | null;
          site_type: string;
          tank_type: string;
          network_group: string | null;
          inventory_site_name: string | null;
          is_active: boolean;
          notes: string | null;
          pressure_min_psi: number | null;
          pressure_far_end: boolean;
          max_active_gensets: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          sort_order?: number;
          parent_id?: string | null;
          area_code?: string | null;
          site_type?: string;
          tank_type?: string;
          network_group?: string | null;
          inventory_site_name?: string | null;
          is_active?: boolean;
          notes?: string | null;
          pressure_min_psi?: number | null;
          pressure_far_end?: boolean;
          max_active_gensets?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          sort_order?: number;
          parent_id?: string | null;
          area_code?: string | null;
          site_type?: string;
          tank_type?: string;
          network_group?: string | null;
          inventory_site_name?: string | null;
          is_active?: boolean;
          notes?: string | null;
          pressure_min_psi?: number | null;
          pressure_far_end?: boolean;
          max_active_gensets?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      gensets: {
        Row: {
          id: string;
          organization_id: string;
          control_no: string;
          brand_model: string | null;
          kva_rating: string | null;
          fuel_type: string;
          status: 'active' | 'standby_yard' | 'under_repair' | 'retired';
          current_location: string | null;
          location_id: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          control_no: string;
          brand_model?: string | null;
          kva_rating?: string | null;
          fuel_type?: string;
          status?: 'active' | 'standby_yard' | 'under_repair' | 'retired';
          current_location?: string | null;
          location_id?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          control_no?: string;
          brand_model?: string | null;
          kva_rating?: string | null;
          fuel_type?: string;
          status?: 'active' | 'standby_yard' | 'under_repair' | 'retired';
          current_location?: string | null;
          location_id?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      genset_transfers: {
        Row: {
          id: string;
          organization_id: string;
          genset_id: string;
          from_location: string | null;
          to_location: string | null;
          from_location_id: string | null;
          to_location_id: string | null;
          from_status: string | null;
          to_status: string | null;
          reason: string | null;
          moved_by: string | null;
          moved_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          genset_id: string;
          from_location?: string | null;
          to_location?: string | null;
          from_location_id?: string | null;
          to_location_id?: string | null;
          from_status?: string | null;
          to_status?: string | null;
          reason?: string | null;
          moved_by?: string | null;
          moved_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          genset_id?: string;
          from_location?: string | null;
          to_location?: string | null;
          from_location_id?: string | null;
          to_location_id?: string | null;
          from_status?: string | null;
          to_status?: string | null;
          reason?: string | null;
          moved_by?: string | null;
          moved_at?: string;
        };
        Relationships: [];
      };
      genset_assignments: {
        Row: {
          id: string;
          organization_id: string;
          genset_id: string;
          location_id: string | null;
          location_name: string | null;
          status: 'active' | 'standby_yard' | 'under_repair' | 'retired';
          effective_from: string;
          effective_to: string | null;
          reason: string | null;
          assigned_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          genset_id: string;
          location_id?: string | null;
          location_name?: string | null;
          status: 'active' | 'standby_yard' | 'under_repair' | 'retired';
          effective_from?: string;
          effective_to?: string | null;
          reason?: string | null;
          assigned_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          genset_id?: string;
          location_id?: string | null;
          location_name?: string | null;
          status?: 'active' | 'standby_yard' | 'under_repair' | 'retired';
          effective_from?: string;
          effective_to?: string | null;
          reason?: string | null;
          assigned_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      holidays: {
        Row: {
          id: string;
          organization_id: string;
          holiday_date: string;
          name: string;
          holiday_type: 'regular' | 'special_non_working' | 'company';
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          holiday_date: string;
          name: string;
          holiday_type?: 'regular' | 'special_non_working' | 'company';
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          holiday_date?: string;
          name?: string;
          holiday_type?: 'regular' | 'special_non_working' | 'company';
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      edit_grants: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          starts_at: string;
          ends_at: string;
          date_from: string | null;
          date_to: string | null;
          note: string | null;
          granted_by: string | null;
          created_at: string;
          revoked_at: string | null;
          revoked_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          starts_at: string;
          ends_at: string;
          date_from?: string | null;
          date_to?: string | null;
          note?: string | null;
          granted_by?: string | null;
          created_at?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          starts_at?: string;
          ends_at?: string;
          date_from?: string | null;
          date_to?: string | null;
          note?: string | null;
          granted_by?: string | null;
          created_at?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Relationships: [];
      };
      change_requests: {
        Row: {
          id: string;
          organization_id: string;
          requester_id: string;
          title: string | null;
          note: string | null;
          status: 'draft' | 'pending' | 'approved' | 'partially_approved' | 'rejected' | 'cancelled';
          submitted_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          review_notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          requester_id: string;
          title?: string | null;
          note?: string | null;
          status?: 'draft' | 'pending' | 'approved' | 'partially_approved' | 'rejected' | 'cancelled';
          submitted_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          review_notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          requester_id?: string;
          title?: string | null;
          note?: string | null;
          status?: 'draft' | 'pending' | 'approved' | 'partially_approved' | 'rejected' | 'cancelled';
          submitted_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          review_notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      change_request_items: {
        Row: {
          id: string;
          request_id: string;
          organization_id: string;
          target_table: 'schedule_assignments' | 'standby_assignments' | 'pm_tasks' | 'leave_records';
          target_id: string | null;
          action: 'upsert' | 'delete';
          operator_id: string | null;
          schedule_date: string | null;
          shift_type_id: string | null;
          area_code_id: string | null;
          standby_type: string | null;
          pm_task_id: string | null;
          pm_title: string | null;
          pm_status: string | null;
          pm_assigned_operator_ids: string[] | null;
          leave_code: string | null;
          leave_start_date: string | null;
          leave_end_date: string | null;
          notes: string | null;
          original_state: ChangeRequestOriginalStateJson | null;
          payload: Record<string, unknown>;
          status: 'pending' | 'approved' | 'rejected' | 'conflict';
          rejection_reason: string | null;
          applied_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          organization_id: string;
          target_table: 'schedule_assignments' | 'standby_assignments' | 'pm_tasks' | 'leave_records';
          target_id?: string | null;
          action?: 'upsert' | 'delete';
          operator_id?: string | null;
          schedule_date?: string | null;
          shift_type_id?: string | null;
          area_code_id?: string | null;
          standby_type?: string | null;
          pm_task_id?: string | null;
          pm_title?: string | null;
          pm_status?: string | null;
          pm_assigned_operator_ids?: string[] | null;
          leave_code?: string | null;
          leave_start_date?: string | null;
          leave_end_date?: string | null;
          notes?: string | null;
          original_state?: ChangeRequestOriginalStateJson | Json | null;
          payload?: Record<string, unknown> | Json;
          status?: 'pending' | 'approved' | 'rejected' | 'conflict';
          rejection_reason?: string | null;
          applied_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          request_id?: string;
          organization_id?: string;
          target_table?: 'schedule_assignments' | 'standby_assignments' | 'pm_tasks' | 'leave_records';
          target_id?: string | null;
          action?: 'upsert' | 'delete';
          operator_id?: string | null;
          schedule_date?: string | null;
          shift_type_id?: string | null;
          area_code_id?: string | null;
          standby_type?: string | null;
          pm_task_id?: string | null;
          pm_title?: string | null;
          pm_status?: string | null;
          pm_assigned_operator_ids?: string[] | null;
          leave_code?: string | null;
          leave_start_date?: string | null;
          leave_end_date?: string | null;
          notes?: string | null;
          original_state?: ChangeRequestOriginalStateJson | Json | null;
          payload?: Record<string, unknown> | Json;
          status?: 'pending' | 'approved' | 'rejected' | 'conflict';
          rejection_reason?: string | null;
          applied_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'change_request_items_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'change_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          kind: string;
          title: string;
          body: string | null;
          href: string | null;
          is_read: boolean;
          dedupe_key: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          kind?: string;
          title: string;
          body?: string | null;
          href?: string | null;
          is_read?: boolean;
          dedupe_key?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          kind?: string;
          title?: string;
          body?: string | null;
          href?: string | null;
          is_read?: boolean;
          dedupe_key?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent: string | null;
          created_at: string;
          last_success_at: string | null;
          last_failure_at: string | null;
          failure_count: number;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent?: string | null;
          created_at?: string;
          last_success_at?: string | null;
          last_failure_at?: string | null;
          failure_count?: number;
        };
        Update: {
          id?: string;
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          user_agent?: string | null;
          created_at?: string;
          last_success_at?: string | null;
          last_failure_at?: string | null;
          failure_count?: number;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: number;
          organization_id: string | null;
          user_id: string | null;
          action: string | null;
          table_name: string | null;
          record_id: string | null;
          old_value: Json | null;
          new_value: Json | null;
          created_at: string;
        };
        Insert: {
          id?: never;
          organization_id?: string | null;
          user_id?: string | null;
          action?: string | null;
          table_name?: string | null;
          record_id?: string | null;
          old_value?: Json | null;
          new_value?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: never;
          organization_id?: string | null;
          user_id?: string | null;
          action?: string | null;
          table_name?: string | null;
          record_id?: string | null;
          old_value?: Json | null;
          new_value?: Json | null;
          created_at?: string;
        };
        Relationships: [];
      };
      daily_activities: {
        Row: {
          id: string;
          organization_id: string;
          activity_date: string;
          logged_by: string | null;
          lead_operator_id: string | null;
          crew_operator_ids: string[];
          shift_type_id: string | null;
          area_code_id: string | null;
          site_or_well: string | null;
          location_id: string | null;
          genset_id: string | null;
          genset_assigned_at: string | null;
          block_lot: string | null;
          activity_type: string;
          pm_task_id: string | null;
          job_order_id: string | null;
          status: 'draft' | 'submitted' | 'verified' | 'flagged';
          started_at: string | null;
          completed_at: string | null;
          gps_lat: number | null;
          gps_lng: number | null;
          notes: string | null;
          details: Record<string, unknown>;
          photo_urls: string[];
          photo_storage_paths: string[];
          photos_expires_at: string | null;
          photos_purged_at: string | null;
          photo_hold: boolean;
          photo_hold_by: string | null;
          photo_hold_at: string | null;
          signature_data: string | null;
          prepared_signature_data: string | null;
          verified_by: string | null;
          verified_at: string | null;
          verified_signature_data: string | null;
          review_note: string | null;
          revision_count?: number;
          resubmitted_at?: string | null;
          is_sample: boolean;
          sample_expires_at: string | null;
          received_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          activity_date?: string;
          logged_by?: string | null;
          lead_operator_id?: string | null;
          crew_operator_ids?: string[];
          shift_type_id?: string | null;
          area_code_id?: string | null;
          site_or_well?: string | null;
          location_id?: string | null;
          genset_id?: string | null;
          genset_assigned_at?: string | null;
          block_lot?: string | null;
          activity_type: string;
          pm_task_id?: string | null;
          job_order_id?: string | null;
          status?: 'draft' | 'submitted' | 'verified' | 'flagged';
          started_at?: string | null;
          completed_at?: string | null;
          gps_lat?: number | null;
          gps_lng?: number | null;
          notes?: string | null;
          details?: Record<string, unknown>;
          photo_urls?: string[];
          photo_storage_paths?: string[];
          photos_expires_at?: string | null;
          photos_purged_at?: string | null;
          photo_hold?: boolean;
          photo_hold_by?: string | null;
          photo_hold_at?: string | null;
          signature_data?: string | null;
          prepared_signature_data?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          verified_signature_data?: string | null;
          review_note?: string | null;
          revision_count?: number;
          resubmitted_at?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          received_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          activity_date?: string;
          logged_by?: string | null;
          lead_operator_id?: string | null;
          crew_operator_ids?: string[];
          shift_type_id?: string | null;
          area_code_id?: string | null;
          site_or_well?: string | null;
          location_id?: string | null;
          genset_id?: string | null;
          genset_assigned_at?: string | null;
          block_lot?: string | null;
          activity_type?: string;
          pm_task_id?: string | null;
          job_order_id?: string | null;
          status?: 'draft' | 'submitted' | 'verified' | 'flagged';
          started_at?: string | null;
          completed_at?: string | null;
          gps_lat?: number | null;
          gps_lng?: number | null;
          notes?: string | null;
          details?: Record<string, unknown>;
          photo_urls?: string[];
          photo_storage_paths?: string[];
          photos_expires_at?: string | null;
          photos_purged_at?: string | null;
          photo_hold?: boolean;
          photo_hold_by?: string | null;
          photo_hold_at?: string | null;
          signature_data?: string | null;
          prepared_signature_data?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          verified_signature_data?: string | null;
          review_note?: string | null;
          revision_count?: number;
          resubmitted_at?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          received_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      job_orders: {
        Row: {
          id: string;
          organization_id: string;
          jo_number: string;
          title: string;
          activity_type: string | null;
          priority: 'low' | 'medium' | 'high';
          area_code_id: string | null;
          site_or_well: string | null;
          location_id: string | null;
          block_lot: string | null;
          account_number: string | null;
          account_name: string | null;
          contact_number: string | null;
          description: string | null;
          assigned_operator_ids: string[];
          deadline: string | null;
          estimated_hours: number | null;
          status: 'pending' | 'in_progress' | 'submitted' | 'completed' | 'cancelled';
          source_activity_id: string | null;
          tat_justification: string | null;
          created_by: string | null;
          completed_at: string | null;
          prepared_signature_data: string | null;
          verified_signature_data: string | null;
          is_sample: boolean;
          sample_expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          jo_number?: string;
          title: string;
          activity_type?: string | null;
          priority?: 'low' | 'medium' | 'high';
          area_code_id?: string | null;
          site_or_well?: string | null;
          location_id?: string | null;
          block_lot?: string | null;
          account_number?: string | null;
          account_name?: string | null;
          contact_number?: string | null;
          description?: string | null;
          assigned_operator_ids?: string[];
          deadline?: string | null;
          estimated_hours?: number | null;
          status?: 'pending' | 'in_progress' | 'submitted' | 'completed' | 'cancelled';
          source_activity_id?: string | null;
          tat_justification?: string | null;
          created_by?: string | null;
          completed_at?: string | null;
          prepared_signature_data?: string | null;
          verified_signature_data?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          jo_number?: string;
          title?: string;
          activity_type?: string | null;
          priority?: 'low' | 'medium' | 'high';
          area_code_id?: string | null;
          site_or_well?: string | null;
          location_id?: string | null;
          block_lot?: string | null;
          account_number?: string | null;
          account_name?: string | null;
          contact_number?: string | null;
          description?: string | null;
          assigned_operator_ids?: string[];
          deadline?: string | null;
          estimated_hours?: number | null;
          status?: 'pending' | 'in_progress' | 'submitted' | 'completed' | 'cancelled';
          source_activity_id?: string | null;
          tat_justification?: string | null;
          created_by?: string | null;
          completed_at?: string | null;
          prepared_signature_data?: string | null;
          verified_signature_data?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      shift_handovers: {
        Row: {
          id: string;
          organization_id: string;
          handover_date: string;
          shift_type_id: string | null;
          area_code_id: string | null;
          outgoing_operator_id: string | null;
          incoming_operator_id: string | null;
          plant_status: 'normal' | 'watch' | 'critical';
          summary: string;
          pending_items: string | null;
          chemical_fuel_notes: string | null;
          created_by: string | null;
          is_sample: boolean;
          sample_expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          handover_date?: string;
          shift_type_id?: string | null;
          area_code_id?: string | null;
          outgoing_operator_id?: string | null;
          incoming_operator_id?: string | null;
          plant_status?: 'normal' | 'watch' | 'critical';
          summary: string;
          pending_items?: string | null;
          chemical_fuel_notes?: string | null;
          created_by?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          handover_date?: string;
          shift_type_id?: string | null;
          area_code_id?: string | null;
          outgoing_operator_id?: string | null;
          incoming_operator_id?: string | null;
          plant_status?: 'normal' | 'watch' | 'critical';
          summary?: string;
          pending_items?: string | null;
          chemical_fuel_notes?: string | null;
          created_by?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      accomplishment_reports: {
        Row: {
          id: string;
          organization_id: string;
          report_date: string;
          shift_type_id: string | null;
          operator_id: string | null;
          submitted_by: string;
          assigned_head_id: string | null;
          prepared_by_name: string;
          prepared_by_title: string;
          prepared_signature_data: string | null;
          checked_by_name: string | null;
          checked_by_title: string | null;
          checked_signature_data: string | null;
          status: 'draft' | 'submitted' | 'checked' | 'returned';
          entries: AccomplishmentEntryJson[];
          summary_notes: string | null;
          head_remarks: string | null;
          submitted_at: string | null;
          checked_by: string | null;
          checked_at: string | null;
          is_sample: boolean;
          sample_expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          report_date: string;
          shift_type_id?: string | null;
          operator_id?: string | null;
          submitted_by?: string;
          assigned_head_id?: string | null;
          prepared_by_name?: string;
          prepared_by_title?: string;
          prepared_signature_data?: string | null;
          checked_by_name?: string | null;
          checked_by_title?: string | null;
          checked_signature_data?: string | null;
          status?: 'draft' | 'submitted' | 'checked' | 'returned';
          entries?: AccomplishmentEntryJson[];
          summary_notes?: string | null;
          head_remarks?: string | null;
          submitted_at?: string | null;
          checked_by?: string | null;
          checked_at?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          report_date?: string;
          shift_type_id?: string | null;
          operator_id?: string | null;
          submitted_by?: string;
          assigned_head_id?: string | null;
          prepared_by_name?: string;
          prepared_by_title?: string;
          prepared_signature_data?: string | null;
          checked_by_name?: string | null;
          checked_by_title?: string | null;
          checked_signature_data?: string | null;
          status?: 'draft' | 'submitted' | 'checked' | 'returned';
          entries?: AccomplishmentEntryJson[];
          summary_notes?: string | null;
          head_remarks?: string | null;
          submitted_at?: string | null;
          checked_by?: string | null;
          checked_at?: string | null;
          is_sample?: boolean;
          sample_expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      org_positions: {
        Row: {
          id: string;
          organization_id: string;
          title: string;
          department_group: string;
          tier: 'executive' | 'support' | 'head' | 'leadman' | 'staff';
          parent_position_id: string | null;
          secondary_parent_id: string | null;
          holder_user_id: string | null;
          holder_operator_id: string | null;
          fallback_name: string | null;
          shift_badge: string | null;
          color_theme: string;
          is_vacant: boolean;
          is_active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          title: string;
          department_group?: string;
          tier?: 'executive' | 'support' | 'head' | 'leadman' | 'staff';
          parent_position_id?: string | null;
          secondary_parent_id?: string | null;
          holder_user_id?: string | null;
          holder_operator_id?: string | null;
          fallback_name?: string | null;
          shift_badge?: string | null;
          color_theme?: string;
          is_vacant?: boolean;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          title?: string;
          department_group?: string;
          tier?: 'executive' | 'support' | 'head' | 'leadman' | 'staff';
          parent_position_id?: string | null;
          secondary_parent_id?: string | null;
          holder_user_id?: string | null;
          holder_operator_id?: string | null;
          fallback_name?: string | null;
          shift_badge?: string | null;
          color_theme?: string;
          is_vacant?: boolean;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sample_photo_cleanup: {
        Row: {
          id: string;
          organization_id: string;
          storage_path: string;
          queued_at: string;
          attempts: number;
          last_error: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          storage_path: string;
          queued_at?: string;
          attempts?: number;
          last_error?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          storage_path?: string;
          queued_at?: string;
          attempts?: number;
          last_error?: string | null;
        };
        Relationships: [];
      };
      route_compute_cache: {
        Row: {
          organization_id: string;
          cache_key: string;
          routed_legs: Json;
          encoded_polylines: Json;
          expires_at: string;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          cache_key: string;
          routed_legs: Json;
          encoded_polylines: Json;
          expires_at: string;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          cache_key?: string;
          routed_legs?: Json;
          encoded_polylines?: Json;
          expires_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      route_compute_rate_hits: {
        Row: {
          id: number;
          user_id: string;
          bucket: 'total' | 'upstream';
          created_at: string;
        };
        Insert: {
          id?: never;
          user_id: string;
          bucket: 'total' | 'upstream';
          created_at?: string;
        };
        Update: {
          id?: never;
          user_id?: string;
          bucket?: 'total' | 'upstream';
          created_at?: string;
        };
        Relationships: [];
      };
      consumable_items: {
        Row: {
          id: string;
          organization_id: string;
          code: string | null;
          name: string;
          category: 'chlorine' | 'fuel' | 'chemical' | 'lubricant' | 'supplies' | 'other';
          unit: string;
          low_stock_threshold: number;
          unit_cost: number;
          is_active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          code?: string | null;
          name: string;
          category?: 'chlorine' | 'fuel' | 'chemical' | 'lubricant' | 'supplies' | 'other';
          unit: string;
          low_stock_threshold?: number;
          unit_cost?: number;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string | null;
          name?: string;
          category?: 'chlorine' | 'fuel' | 'chemical' | 'lubricant' | 'supplies' | 'other';
          unit?: string;
          low_stock_threshold?: number;
          unit_cost?: number;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      consumable_movements: {
        Row: {
          id: string;
          organization_id: string;
          item_id: string;
          site_name: string;
          location_id: string | null;
          movement_type:
            | 'opening_stock'
            | 'delivery'
            | 'manual_usage'
            | 'adjustment'
            | 'transfer_in'
            | 'transfer_out'
            | 'activity_usage'
            | 'activity_delivery';
          quantity_delta: number;
          movement_date: string;
          activity_id: string | null;
          transfer_group_id?: string | null;
          reference_no: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          item_id: string;
          site_name: string;
          location_id?: string | null;
          movement_type:
            | 'opening_stock'
            | 'delivery'
            | 'manual_usage'
            | 'adjustment'
            | 'transfer_in'
            | 'transfer_out'
            | 'activity_usage'
            | 'activity_delivery';
          quantity_delta: number;
          movement_date?: string;
          activity_id?: string | null;
          transfer_group_id?: string | null;
          reference_no?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          item_id?: string;
          site_name?: string;
          location_id?: string | null;
          movement_type?:
            | 'opening_stock'
            | 'delivery'
            | 'manual_usage'
            | 'adjustment'
            | 'transfer_in'
            | 'transfer_out'
            | 'activity_usage'
            | 'activity_delivery';
          quantity_delta?: number;
          movement_date?: string;
          activity_id?: string | null;
          transfer_group_id?: string | null;
          reference_no?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      consumable_pack_sizes: {
        Row: {
          id: string;
          item_code: string;
          pack_unit: string;
          label: string;
          factor: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          item_code: string;
          pack_unit: string;
          label: string;
          factor: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          item_code?: string;
          pack_unit?: string;
          label?: string;
          factor?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      late_log_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          organization_id: string
          payload: Json
          status: string
          submitted_by: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id: string
          organization_id: string
          payload: Json
          status?: string
          submitted_by: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          organization_id?: string
          payload?: Json
          status?: string
          submitted_by?: string
        }
        Relationships: []
      }
      daily_activity_revisions: {
        Row: {
          id: string;
          organization_id: string;
          activity_id: string;
          revision_no: number;
          edited_by: string | null;
          previous_status: string;
          previous_review_note: string | null;
          previous_site_or_well: string | null;
          previous_notes: string | null;
          previous_details: Record<string, unknown>;
          created_at: string;
          previous_activity_date: string | null;
          previous_started_at: string | null;
          previous_completed_at: string | null;
          correction_reason: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          activity_id: string;
          revision_no: number;
          edited_by?: string | null;
          previous_status: string;
          previous_review_note?: string | null;
          previous_site_or_well?: string | null;
          previous_notes?: string | null;
          previous_details?: Record<string, unknown>;
          created_at?: string;
          previous_activity_date?: string | null;
          previous_started_at?: string | null;
          previous_completed_at?: string | null;
          correction_reason?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          activity_id?: string;
          revision_no?: number;
          edited_by?: string | null;
          previous_status?: string;
          previous_review_note?: string | null;
          previous_site_or_well?: string | null;
          previous_notes?: string | null;
          previous_details?: Record<string, unknown>;
          created_at?: string;
          previous_activity_date?: string | null;
          previous_started_at?: string | null;
          previous_completed_at?: string | null;
          correction_reason?: string | null;
        };
        Relationships: [];
      };
      route_bases: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          lat: number;
          lng: number;
          is_default: boolean;
          operator_ids: string[];
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          lat: number;
          lng: number;
          is_default?: boolean;
          operator_ids?: string[];
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          lat?: number;
          lng?: number;
          is_default?: boolean;
          operator_ids?: string[];
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      incident_reports: {
        Row: {
          id: string;
          organization_id: string;
          status: string;
          reported_by: string | null;
          reporter_operator_id: string | null;
          assigned_superior_id: string | null;
          involved_operator_ids: string[];
          involved_employees: string;
          position: string;
          division_dept: string;
          immediate_superior: string;
          site_or_well: string | null;
          location: string;
          incident_date: string;
          incident_time: string;
          incident_details: string;
          incident_causes: string;
          immediate_action_plan: string;
          follow_up_recommendation: string;
          prepared_by_name: string;
          prepared_signature_data: string | null;
          submitted_at: string | null;
          noted_by: string | null;
          noted_at: string | null;
          noted_by_name: string | null;
          noted_signature_data: string | null;
          return_note: string | null;
          photo_urls: string[];
          photo_storage_paths: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          status?: string;
          reported_by?: string | null;
          reporter_operator_id?: string | null;
          assigned_superior_id?: string | null;
          involved_operator_ids?: string[];
          involved_employees?: string;
          position?: string;
          division_dept?: string;
          immediate_superior?: string;
          site_or_well?: string | null;
          location?: string;
          incident_date?: string;
          incident_time?: string;
          incident_details?: string;
          incident_causes?: string;
          immediate_action_plan?: string;
          follow_up_recommendation?: string;
          prepared_by_name?: string;
          prepared_signature_data?: string | null;
          submitted_at?: string | null;
          noted_by?: string | null;
          noted_at?: string | null;
          noted_by_name?: string | null;
          noted_signature_data?: string | null;
          return_note?: string | null;
          photo_urls?: string[];
          photo_storage_paths?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          status?: string;
          reported_by?: string | null;
          reporter_operator_id?: string | null;
          assigned_superior_id?: string | null;
          involved_operator_ids?: string[];
          involved_employees?: string;
          position?: string;
          division_dept?: string;
          immediate_superior?: string;
          site_or_well?: string | null;
          location?: string;
          incident_date?: string;
          incident_time?: string;
          incident_details?: string;
          incident_causes?: string;
          immediate_action_plan?: string;
          follow_up_recommendation?: string;
          prepared_by_name?: string;
          prepared_signature_data?: string | null;
          submitted_at?: string | null;
          noted_by?: string | null;
          noted_at?: string | null;
          noted_by_name?: string | null;
          noted_signature_data?: string | null;
          return_note?: string | null;
          photo_urls?: string[];
          photo_storage_paths?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pavia_meter_remarks: {
        Row: {
          id: string;
          organization_id: string;
          meter_key: string;
          remark_date: string;
          status: string;
          note: string | null;
          confirmed_by: string;
          confirmed_at: string;
          resolved_at: string | null;
          resolved_by: string | null;
          resolved_via: string | null;
          resolved_activity_id: string | null;
          resolved_reading_id: string | null;
          resolution_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          meter_key: string;
          remark_date: string;
          status: string;
          note?: string | null;
          confirmed_by: string;
          confirmed_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          resolved_via?: string | null;
          resolved_activity_id?: string | null;
          resolved_reading_id?: string | null;
          resolution_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          meter_key?: string;
          remark_date?: string;
          status?: string;
          note?: string | null;
          confirmed_by?: string;
          confirmed_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          resolved_via?: string | null;
          resolved_activity_id?: string | null;
          resolved_reading_id?: string | null;
          resolution_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pavia_plant_daily_readings: {
        Row: {
          id: string;
          organization_id: string;
          reading_date: string;
          reading_time: string | null;
          power_meter_kwh: number;
          intake_raw_m3: number;
          pre_mmf_m3: number;
          post_bf_product_m3: number | null;
          belcy_commercial_m3: number | null;
          distribution_m3: number;
          free_water_m3: number;
          custom_meter_readings: Json;
          meter_reset_flags: Json;
          meter_photo_urls: string[];
          meter_photo_storage_paths: string[];
          product_tank_levels: Json;
          active_pumps: Json;
          clarifier_desludging: Json;
          logged_by: string | null;
          logged_by_operator_id: string | null;
          verified_by: string | null;
          verified_at: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          reading_date: string;
          reading_time?: string | null;
          power_meter_kwh: number;
          intake_raw_m3: number;
          pre_mmf_m3: number;
          post_bf_product_m3?: number | null;
          belcy_commercial_m3?: number | null;
          distribution_m3: number;
          free_water_m3: number;
          custom_meter_readings?: Json;
          meter_reset_flags?: Json;
          meter_photo_urls?: string[];
          meter_photo_storage_paths?: string[];
          product_tank_levels?: Json;
          active_pumps?: Json;
          clarifier_desludging?: Json;
          logged_by?: string | null;
          logged_by_operator_id?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          reading_date?: string;
          reading_time?: string | null;
          power_meter_kwh?: number;
          intake_raw_m3?: number;
          pre_mmf_m3?: number;
          post_bf_product_m3?: number | null;
          belcy_commercial_m3?: number | null;
          distribution_m3?: number;
          free_water_m3?: number;
          custom_meter_readings?: Json;
          meter_reset_flags?: Json;
          meter_photo_urls?: string[];
          meter_photo_storage_paths?: string[];
          product_tank_levels?: Json;
          active_pumps?: Json;
          clarifier_desludging?: Json;
          logged_by?: string | null;
          logged_by_operator_id?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pavia_plant_cost_rates: {
        Row: {
          id: string;
          organization_id: string;
          effective_date: string;
          power_rate_per_kwh: number;
          power_meter_multiplier: number;
          pac_cost_per_kg: number | null;
          polymer_cost_per_kg: number | null;
          chlorine_gran_cost_per_kg: number | null;
          chlorine_liq_cost_per_l: number | null;
          bag_filter_5um_cost_per_pc: number | null;
          diesel_cost_per_l: number | null;
          notes: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          effective_date: string;
          power_rate_per_kwh?: number;
          power_meter_multiplier?: number;
          pac_cost_per_kg?: number | null;
          polymer_cost_per_kg?: number | null;
          chlorine_gran_cost_per_kg?: number | null;
          chlorine_liq_cost_per_l?: number | null;
          bag_filter_5um_cost_per_pc?: number | null;
          diesel_cost_per_l?: number | null;
          notes?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          effective_date?: string;
          power_rate_per_kwh?: number;
          power_meter_multiplier?: number;
          pac_cost_per_kg?: number | null;
          polymer_cost_per_kg?: number | null;
          chlorine_gran_cost_per_kg?: number | null;
          chlorine_liq_cost_per_l?: number | null;
          bag_filter_5um_cost_per_pc?: number | null;
          diesel_cost_per_l?: number | null;
          notes?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pavia_plant_config: {
        Row: {
          id: string;
          organization_id: string;
          power_meter_multiplier: number;
          target_reading_time: string;
          power_meter_serial: string | null;
          intake_meter_serial: string | null;
          pre_mmf_meter_serial: string | null;
          post_bf_meter_serial: string | null;
          belcy_meter_serial: string | null;
          distribution_meter_serial: string | null;
          free_water_meter_serial: string | null;
          meter_labels: Json;
          custom_meters: Json;
          min_recovery_pct: number;
          max_specific_energy_kwh_m3: number;
          max_product_turbidity_ntu: number;
          max_clarifier_loss_pct: number;
          max_pac_dose_mg_l: number;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          power_meter_multiplier?: number;
          target_reading_time?: string;
          power_meter_serial?: string | null;
          intake_meter_serial?: string | null;
          pre_mmf_meter_serial?: string | null;
          post_bf_meter_serial?: string | null;
          belcy_meter_serial?: string | null;
          distribution_meter_serial?: string | null;
          free_water_meter_serial?: string | null;
          meter_labels?: Json;
          custom_meters?: Json;
          min_recovery_pct?: number;
          max_specific_energy_kwh_m3?: number;
          max_product_turbidity_ntu?: number;
          max_clarifier_loss_pct?: number;
          max_pac_dose_mg_l?: number;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          power_meter_multiplier?: number;
          target_reading_time?: string;
          power_meter_serial?: string | null;
          intake_meter_serial?: string | null;
          pre_mmf_meter_serial?: string | null;
          post_bf_meter_serial?: string | null;
          belcy_meter_serial?: string | null;
          distribution_meter_serial?: string | null;
          free_water_meter_serial?: string | null;
          meter_labels?: Json;
          custom_meters?: Json;
          min_recovery_pct?: number;
          max_specific_energy_kwh_m3?: number;
          max_product_turbidity_ntu?: number;
          max_clarifier_loss_pct?: number;
          max_pac_dose_mg_l?: number;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      nwrb_permittee_profile: {
        Row: {
          organization_id: string;
          permittee_name: string;
          mailing_address: string;
          contact_person: string;
          email: string;
          tel_nos: string;
          mobile_nos: string;
          fax_nos: string;
          default_prepared_by_name: string;
          default_prepared_by_title: string;
          default_submitted_by_name: string;
          default_submitted_by_title: string;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          permittee_name?: string;
          mailing_address?: string;
          contact_person?: string;
          email?: string;
          tel_nos?: string;
          mobile_nos?: string;
          fax_nos?: string;
          default_prepared_by_name?: string;
          default_prepared_by_title?: string;
          default_submitted_by_name?: string;
          default_submitted_by_title?: string;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          permittee_name?: string;
          mailing_address?: string;
          contact_person?: string;
          email?: string;
          tel_nos?: string;
          mobile_nos?: string;
          fax_nos?: string;
          default_prepared_by_name?: string;
          default_prepared_by_title?: string;
          default_submitted_by_name?: string;
          default_submitted_by_title?: string;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      nwrb_permittee_profiles: {
        Row: {
          id: string;
          organization_id: string;
          profile_name: string;
          permittee_name: string;
          mailing_address: string;
          contact_person: string;
          email: string;
          tel_nos: string;
          mobile_nos: string;
          fax_nos: string;
          default_prepared_by_name: string;
          default_prepared_by_title: string;
          default_submitted_by_name: string;
          default_submitted_by_title: string;
          sort_order: number;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          profile_name: string;
          permittee_name?: string;
          mailing_address?: string;
          contact_person?: string;
          email?: string;
          tel_nos?: string;
          mobile_nos?: string;
          fax_nos?: string;
          default_prepared_by_name?: string;
          default_prepared_by_title?: string;
          default_submitted_by_name?: string;
          default_submitted_by_title?: string;
          sort_order?: number;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          profile_name?: string;
          permittee_name?: string;
          mailing_address?: string;
          contact_person?: string;
          email?: string;
          tel_nos?: string;
          mobile_nos?: string;
          fax_nos?: string;
          default_prepared_by_name?: string;
          default_prepared_by_title?: string;
          default_submitted_by_name?: string;
          default_submitted_by_title?: string;
          sort_order?: number;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      nwrb_sources: {
        Row: {
          id: string;
          organization_id: string;
          location_id: string | null;
          source_name: string;
          source_kind: 'groundwater' | 'surfacewater';
          permit_type: 'water_permit' | 'conditional_water_permit';
          permit_no: string;
          purpose: string;
          granted_lps: number | null;
          date_issued: string | null;
          source_location: string;
          nwrb_tag_no: string;
          latitude: string;
          longitude: string;
          permittee_override: string | null;
          permittee_profile_id: string | null;
          meter_brand: string;
          meter_serial_no: string;
          meter_size: string;
          is_meter_tested: boolean | null;
          test_result: string;
          date_tested: string | null;
          testing_lab: string;
          pavia_meter_column: 'intake_raw_m3' | 'pre_mmf_m3' | 'distribution_m3' | null;
          is_active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          location_id?: string | null;
          source_name: string;
          source_kind?: 'groundwater' | 'surfacewater';
          permit_type?: 'water_permit' | 'conditional_water_permit';
          permit_no?: string;
          purpose?: string;
          granted_lps?: number | null;
          date_issued?: string | null;
          source_location?: string;
          nwrb_tag_no?: string;
          latitude?: string;
          longitude?: string;
          permittee_override?: string | null;
          permittee_profile_id?: string | null;
          meter_brand?: string;
          meter_serial_no?: string;
          meter_size?: string;
          is_meter_tested?: boolean | null;
          test_result?: string;
          date_tested?: string | null;
          testing_lab?: string;
          pavia_meter_column?: 'intake_raw_m3' | 'pre_mmf_m3' | 'distribution_m3' | null;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          location_id?: string | null;
          source_name?: string;
          source_kind?: 'groundwater' | 'surfacewater';
          permit_type?: 'water_permit' | 'conditional_water_permit';
          permit_no?: string;
          purpose?: string;
          granted_lps?: number | null;
          date_issued?: string | null;
          source_location?: string;
          nwrb_tag_no?: string;
          latitude?: string;
          longitude?: string;
          permittee_override?: string | null;
          permittee_profile_id?: string | null;
          meter_brand?: string;
          meter_serial_no?: string;
          meter_size?: string;
          is_meter_tested?: boolean | null;
          test_result?: string;
          date_tested?: string | null;
          testing_lab?: string;
          pavia_meter_column?: 'intake_raw_m3' | 'pre_mmf_m3' | 'distribution_m3' | null;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      nwrb_monthly_readings: {
        Row: {
          id: string;
          organization_id: string;
          source_id: string;
          reading_year: number;
          reading_month: number;
          reading_date: string | null;
          initial_m3: number | null;
          final_m3: number | null;
          consumption_m3: number | null;
          data_source: 'manual' | 'pavia_auto' | 'activity_log' | 'well_auto';
          activity_id: string | null;
          photo_url: string | null;
          notes: string | null;
          logged_by: string | null;
          verified_by: string | null;
          verified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          source_id: string;
          reading_year: number;
          reading_month: number;
          reading_date?: string | null;
          initial_m3?: number | null;
          final_m3?: number | null;
          consumption_m3?: number | null;
          data_source?: 'manual' | 'pavia_auto' | 'activity_log' | 'well_auto';
          activity_id?: string | null;
          photo_url?: string | null;
          notes?: string | null;
          logged_by?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          source_id?: string;
          reading_year?: number;
          reading_month?: number;
          reading_date?: string | null;
          initial_m3?: number | null;
          final_m3?: number | null;
          consumption_m3?: number | null;
          data_source?: 'manual' | 'pavia_auto' | 'activity_log' | 'well_auto';
          activity_id?: string | null;
          photo_url?: string | null;
          notes?: string | null;
          logged_by?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      nwrb_meter_replacements: {
        Row: {
          id: string;
          organization_id: string;
          source_id: string;
          date_replaced: string;
          old_serial_no: string;
          old_final_reading_m3: number | null;
          new_serial_no: string;
          new_initial_reading_m3: number | null;
          reported_to_nwrb_at: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          source_id: string;
          date_replaced: string;
          old_serial_no?: string;
          old_final_reading_m3?: number | null;
          new_serial_no?: string;
          new_initial_reading_m3?: number | null;
          reported_to_nwrb_at?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          source_id?: string;
          date_replaced?: string;
          old_serial_no?: string;
          old_final_reading_m3?: number | null;
          new_serial_no?: string;
          new_initial_reading_m3?: number | null;
          reported_to_nwrb_at?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      nwrb_quarterly_submissions: {
        Row: {
          id: string;
          organization_id: string;
          source_id: string;
          report_year: number;
          period_key: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'YTD' | 'CUSTOM';
          period_start: string;
          period_end: string;
          status: 'draft' | 'prepared' | 'submitted';
          nwrb_ref_no: string | null;
          submitted_date: string | null;
          prepared_by: string | null;
          prepared_by_name: string;
          prepared_by_title: string;
          prepared_signature_data: string | null;
          submitted_by: string | null;
          submitted_by_name: string;
          submitted_by_title: string;
          submitted_signature_data: string | null;
          include_digital_signatures: boolean;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          source_id: string;
          report_year: number;
          period_key: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'YTD' | 'CUSTOM';
          period_start: string;
          period_end: string;
          status?: 'draft' | 'prepared' | 'submitted';
          nwrb_ref_no?: string | null;
          submitted_date?: string | null;
          prepared_by?: string | null;
          prepared_by_name?: string;
          prepared_by_title?: string;
          prepared_signature_data?: string | null;
          submitted_by?: string | null;
          submitted_by_name?: string;
          submitted_by_title?: string;
          submitted_signature_data?: string | null;
          include_digital_signatures?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          source_id?: string;
          report_year?: number;
          period_key?: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'YTD' | 'CUSTOM';
          period_start?: string;
          period_end?: string;
          status?: 'draft' | 'prepared' | 'submitted';
          nwrb_ref_no?: string | null;
          submitted_date?: string | null;
          prepared_by?: string | null;
          prepared_by_name?: string;
          prepared_by_title?: string;
          prepared_signature_data?: string | null;
          submitted_by?: string | null;
          submitted_by_name?: string;
          submitted_by_title?: string;
          submitted_signature_data?: string | null;
          include_digital_signatures?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      work_needing_follow_up: { Args: Record<string, never>; Returns: import('../ongoing-work').UnassignedWork[] };
      facility_status_at: { Args: { p_day: string }; Returns: import('../facility-outage').FacilityStatus[] };
      decide_late_log: {
        Args: {
          p_id: string
          p_approve: boolean
        }
        Returns: undefined
      }
      correct_activity_time: {
        Args: {
          p_activity_id: string;
          p_date: string;
          p_started_at: string | null;
          p_completed_at: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      submit_change_request: {
        Args: { p_request_id: string; p_note?: string | null };
        Returns: Json;
      };
      approve_change_request: {
        Args: {
          p_request_id: string;
          p_item_ids?: string[] | null;
          p_reject_item_ids?: string[] | null;
          p_review_notes?: string | null;
          p_force_conflicts?: boolean;
          p_allow_self_override?: boolean;
        };
        Returns: Json;
      };
      reject_change_request: {
        Args: {
          p_request_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      merge_pm_location: {
        Args: {
          p_source_id: string;
          p_target_id: string;
        };
        Returns: Json;
      };
      transfer_genset: {
        Args: {
          p_genset_id: string;
          p_to_location?: string | null;
          p_new_status?: string | null;
          p_effective_at?: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      swap_gensets: {
        Args: {
          p_genset_a_id: string;
          p_genset_b_id: string;
          p_effective_at?: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      save_my_signature: {
        Args: {
          p_signature_data?: string | null;
        };
        Returns: Json;
      };
      update_org_chart_meta: {
        Args: {
          p_org_id: string;
          p_meta: OrgChartMetaJson | Json;
        };
        Returns: undefined;
      };
      sample_cleanup_health: { Args: Record<PropertyKey, never>; Returns: Json };
      pavia_shift_history: {
        Args: Record<PropertyKey, never>;
        Returns: { task: string; unit_name: string; log_date: string; finished_at: string | null }[];
      };
      setup_health: { Args: Record<PropertyKey, never>; Returns: Json };
      generate_accomplishment_reminders: { Args: { p_target_user_id?: string | null; p_now?: string }; Returns: number };
      sync_my_accomplishment_reminders: { Args: Record<PropertyKey, never>; Returns: number };
      send_accomplishment_nudge: { Args: { p_target_user_id: string; p_report_date: string; p_shift_type_id?: string | null; p_note?: string | null }; Returns: Json };
      list_staff_phone_numbers: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{ entity_type: string; entity_id: string; phone_number: string }>;
      };
      get_consumable_site_balances: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          site_key: string;
          site_name: string;
          item_id: string;
          balance: number;
          movement_count: number;
          last_movement_date: string | null;
        }>;
      };
      purge_expired_sample_records: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          activities_deleted: number;
          job_orders_deleted: number;
          handovers_deleted: number;
          reports_deleted: number;
        }>;
      };
      purge_expired_route_compute_state: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          purged_cache_rows: number;
          purged_rate_hits: number;
        }>;
      };
      check_route_compute_rate_limit: {
        Args: {
          p_user_id: string;
          p_bucket: string;
        };
        Returns: Array<{
          allowed: boolean;
          remaining: number;
          retry_after_seconds: number;
        }>;
      };
      get_route_compute_cache: {
        Args: {
          p_org_id: string;
          p_cache_key: string;
        };
        Returns: Array<{
          routed_legs: Json;
          encoded_polylines: Json;
        }>;
      };
      set_route_compute_cache: {
        Args: {
          p_org_id: string;
          p_cache_key: string;
          p_routed_legs: Json;
          p_encoded_polylines: Json;
        };
        Returns: undefined;
      };
      bootstrap_initial_org_admin: {
        Args: {
          p_org_name?: string;
          p_admin_email?: string | null;
          p_admin_full_name?: string | null;
        };
        Returns: string;
      };
      purge_expired_telemetry_pii: {
        Args: {
          p_retention_days?: number;
        };
        Returns: Array<{
          activities_scrubbed: number;
          job_orders_scrubbed: number;
        }>;
      };
      seed_default_consumables: {
        Args: {
          p_org_id: string;
        };
        Returns: undefined;
      };
      seed_nwrb_sources_from_locations: {
        Args: {
          p_org_id: string;
        };
        Returns: number;
      };
      current_org: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
      current_role_name: {
        Args: Record<PropertyKey, never>;
        Returns: AppRole | null;
      };
      current_operator_id: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
    };
    Enums: {
      app_role: AppRole;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
