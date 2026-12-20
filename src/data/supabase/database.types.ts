export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      contract_roadmaps: {
        Row: { workspace_id: string; contract_ids: string[]; id: string; image: string }
        Insert: { workspace_id: string; contract_ids: string[]; id: string; image: string }
        Update: never
        Relationships: []
      }
      dossier_roadmaps: {
        Row: { dossier_id: string; workspace_id: string; id: string; image: string }
        Insert: { dossier_id: string; workspace_id: string; id: string; image: string }
        Update: never
        Relationships: [{ foreignKeyName: "dossier_roadmaps_dossier_id_fkey"; columns: ["dossier_id"]; isOneToOne: false; referencedRelation: "dossiers"; referencedColumns: ["id"] }]
      }
      private_lot_magnets: {
        Row: { owner_id: string; workspace_id: string; fiscal_year: string; revision: string; document: Json }
        Insert: { owner_id: string; workspace_id: string; fiscal_year: string; revision: string; document: Json }
        Update: { revision?: string; document?: Json }
        Relationships: []
      }
      private_import_reports: {
        Row: { owner_id: string; workspace_id: string; report_id: string; revision: string; document: Json }
        Insert: { owner_id: string; workspace_id: string; report_id: string; revision: string; document: Json }
        Update: { revision?: string; document?: Json }
        Relationships: []
      }
      restriction_entries: {
        Row: { nif: string; nom: string; prenom: string; categorie: string; category_key: string }
        Insert: { nif: string; nom: string; prenom: string; categorie: string }
        Update: { nif?: string; nom?: string; prenom?: string; categorie?: string }
        Relationships: []
      }
      app_users: {
        Row: {
          failed_password_attempts: number
          suspension_epoch: number
          is_suspended: boolean
          created_at: string | null
          full_name: string
          id: string
          password: string
          role: string
          updated_at: string | null
          username: string
          workspaces: string[]
        }
        Insert: {
          is_suspended?: boolean
          created_at?: string | null
          full_name: string
          id?: string
          password: string
          role?: string
          updated_at?: string | null
          username: string
          workspaces?: string[]
        }
        Update: {
          is_suspended?: boolean
          created_at?: string | null
          full_name?: string
          id?: string
          password?: string
          role?: string
          updated_at?: string | null
          username?: string
          workspaces?: string[]
        }
        Relationships: []
      }
      app_task_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          last_used_at: string
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          last_used_at?: string
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          last_used_at?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_task_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          }
        ]
      }
      autocompletion: {
        Row: {
          address_keywords: string | null
          commune: string | null
          created_at: string
          default_salary: number | null
          institution_type: string | null
          source_url: string | null
          version: number
          department: string | null
          id: string
          label: string
          order_index: number
          type: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          address_keywords?: string | null
          commune?: string | null
          created_at?: string
          default_salary?: number | null
          institution_type?: string | null
          source_url?: string | null
          version?: number
          department?: string | null
          id: string
          label: string
          order_index?: number
          type: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          address_keywords?: string | null
          commune?: string | null
          created_at?: string
          default_salary?: number | null
          institution_type?: string | null
          source_url?: string | null
          version?: number
          department?: string | null
          id?: string
          label?: string
          order_index?: number
          type?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "autocompletion_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_print_jobs: {
        Row: {
          contract_ids_json: string
          created_at: string
          id: string
          printed_at: string | null
          workspace_id: string
        }
        Insert: {
          contract_ids_json: string
          created_at: string
          id: string
          printed_at?: string | null
          workspace_id: string
        }
        Update: {
          contract_ids_json?: string
          created_at?: string
          id?: string
          printed_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_print_jobs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ministres: {
        Row: { id: string; nom_complet: string; sexe: string; nif: string; ninu: string; debut_mandat: string | null; fin_mandat: string | null; created_at: string }
        Insert: { id: string; nom_complet: string; sexe: string; nif: string; ninu: string; debut_mandat?: string | null; fin_mandat?: string | null; created_at?: string }
        Update: { id?: string; nom_complet?: string; sexe?: string; nif?: string; ninu?: string; debut_mandat?: string | null; fin_mandat?: string | null; created_at?: string }
        Relationships: []
      }
      ministre_actuel: {
        Row: { singleton: boolean; ministre_id: string }
        Insert: { singleton?: boolean; ministre_id: string }
        Update: { singleton?: boolean; ministre_id?: string }
        Relationships: [{ foreignKeyName: "ministre_actuel_ministre_id_fkey"; columns: ["ministre_id"]; isOneToOne: false; referencedRelation: "ministres"; referencedColumns: ["id"] }]
      }
      contrat: {
        Row: {
          modified_at: string | null
          annee_fiscale: string
          document_alerts: Json
          identifier_alerts: string[]
          commentaire: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          dossier_id: string | null
          duree_contrat: number
          historique_saisie: string | null
          draft_id: string
          ministre_id: string
          id_contrat: string
          lieu_affectation: string
          nif: string
          salaire_en_chiffre: number
          status: string
          titre: string
          updated_at: string | null
          workspace_id: string
        }
        Insert: {
          modified_at?: string | null
          annee_fiscale: string
          document_alerts?: Json
          identifier_alerts?: string[]
          commentaire?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          dossier_id?: string | null
          duree_contrat?: number
          historique_saisie?: string | null
          draft_id?: string
          ministre_id?: string
          id_contrat: string
          lieu_affectation: string
          nif: string
          salaire_en_chiffre: number
          status?: string
          titre: string
          updated_at?: string | null
          workspace_id?: string
        }
        Update: {
          modified_at?: string | null
          annee_fiscale?: string
          document_alerts?: Json
          identifier_alerts?: string[]
          commentaire?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          dossier_id?: string | null
          duree_contrat?: number
          historique_saisie?: string | null
          draft_id?: string
          ministre_id?: string
          id_contrat?: string
          lieu_affectation?: string
          nif?: string
          salaire_en_chiffre?: number
          status?: string
          titre?: string
          updated_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contrat_ministre_id_fkey"
            columns: ["ministre_id"]
            isOneToOne: false
            referencedRelation: "ministres"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contrat_dossier_id_fkey"
            columns: ["dossier_id"]
            isOneToOne: false
            referencedRelation: "dossiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contrat_nif_fkey"
            columns: ["nif"]
            isOneToOne: false
            referencedRelation: "identification"
            referencedColumns: ["nif"]
          },
          {
            foreignKeyName: "contrat_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      dossiers: {
        Row: {
          parent_id: string | null
          color: string | null
          modified_at: string | null
          comment: string | null
          contract_target_count: number
          created_at: string
          deadline_date: string | null
          deleted_at: string | null
          focal_point: string | null
          id: string
          id_contrat: string[] | null
          is_ephemeral: boolean
          name: string
          priority: string
          roadmap_sheet_number: string | null
          status: string
          updated_at: string | null
          workspace_id: string | null
        }
        Insert: {
          parent_id?: string | null
          color?: string | null
          modified_at?: string | null
          comment?: string | null
          contract_target_count?: number
          created_at?: string
          deadline_date?: string | null
          deleted_at?: string | null
          focal_point?: string | null
          id: string
          id_contrat?: string[] | null
          is_ephemeral?: boolean
          name: string
          priority?: string
          roadmap_sheet_number?: string | null
          status?: string
          updated_at?: string | null
          workspace_id?: string | null
        }
        Update: {
          parent_id?: string | null
          color?: string | null
          modified_at?: string | null
          comment?: string | null
          contract_target_count?: number
          created_at?: string
          deadline_date?: string | null
          deleted_at?: string | null
          focal_point?: string | null
          id?: string
          id_contrat?: string[] | null
          is_ephemeral?: boolean
          name?: string
          priority?: string
          roadmap_sheet_number?: string | null
          status?: string
          updated_at?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dossiers_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "dossiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dossiers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      identification: {
        Row: {
          modified_at: string | null
          adresse: string
          created_at: string
          deleted_at: string | null
          nif: string
          ninu: string | null
          nom: string
          prenom: string
          sexe: string | null
          telephone: string | null
          updated_at: string | null
          workspace_id: string
        }
        Insert: {
          modified_at?: string | null
          adresse: string
          created_at?: string
          deleted_at?: string | null
          nif: string
          ninu?: string | null
          nom: string
          prenom: string
          sexe?: string | null
          telephone?: string | null
          updated_at?: string | null
          workspace_id?: string
        }
        Update: {
          modified_at?: string | null
          adresse?: string
          created_at?: string
          deleted_at?: string | null
          nif?: string
          ninu?: string | null
          nom?: string
          prenom?: string
          sexe?: string | null
          telephone?: string | null
          updated_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "identification_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at: string
          deleted_at?: string | null
          id: string
          name: string
          updated_at: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      contract_tags: {
        Row: {
          contract_id: string
          created_at: string
          tag_id: string
        }
        Insert: {
          contract_id: string
          created_at?: string
          tag_id: string
        }
        Update: {
          contract_id?: string
          created_at?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_tags_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contrat"
            referencedColumns: ["id_contrat"]
          },
          {
            foreignKeyName: "contract_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          }
        ]
      }
      tags: {
        Row: {
          color: string | null
          created_at: string
          id: string
          name: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      private_tasks: {
        Row: {
          completed: boolean
          completed_at: string | null
          notes?: string
          kind?: string
          content: string
          created_at: string
          created_by: string
          id: string
          owner_id: string
          status: string
          updated_at: string
        }
        Insert: {
          completed?: boolean
          completed_at?: string | null
          notes?: string
          kind?: string
          content: string
          created_at?: string
          created_by: string
          id?: string
          owner_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          completed?: boolean
          completed_at?: string | null
          notes?: string
          kind?: string
          content?: string
          created_at?: string
          created_by?: string
          id?: string
          owner_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "private_tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "private_tasks_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          }
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      delete_dossier_latest: {
        Args: { p_id: string; p_workspace_id: string; p_modified_at: string };
        Returns: number;
      };
      sync_identification_latest: {
        Args: { p_record: Json; p_modified_at: string };
        Returns: Json;
      };
      set_app_user_suspended: {
        Args: { p_session_token: string; p_user_id: string; p_is_suspended: boolean }
        Returns: boolean
      }
      authenticate_app_user: {
        Args: { p_user_id: string; p_password: string }
        Returns: Json
      }
      report_offline_suspension: {
        Args: { p_session_token: string }
        Returns: boolean
      }
      login_app_user: {
        Args: { p_username: string; p_password: string }
        Returns: Json
      }
      read_restriction_snapshot: {
        Args: { p_revision: string | null }
        Returns: { revision: string; rows?: { nif: string; firstName: string; lastName: string; category: string }[] }
      }
      apply_restriction_change: { Args: { p_id: string; p_kind: string; p_items: Json }; Returns: string }
      read_contract_drafts: { Args: { p_session_token: string }; Returns: Json }
      manage_contract_drafts: { Args: { p_session_token: string; p_input: Json }; Returns: Json }
      read_ministers: { Args: { p_session_token: string }; Returns: Json }
      manage_ministers: { Args: { p_session_token: string; p_input: Json }; Returns: Json }
      read_institution_prepositions: { Args: { p_session_token: string }; Returns: Json }
      save_institution_prepositions: { Args: { p_session_token: string; p_rules: Json }; Returns: Json }
      learn_institution: {
        Args: { p_session_token: string; p_workspace_id: string; p_entry: Json }
        Returns: Json
      }
      save_institution: {
        Args: { p_session_token: string; p_workspace_id: string; p_entry: Json }
        Returns: Json
      }
      manage_identification_attachments: { Args: { p_session_token: string; p_person_id: string; p_action: string; p_document?: Json }; Returns: Json }
      manage_person_attachments: { Args: { p_session_token: string; p_contract_id: string; p_action: string; p_document?: Json }; Returns: Json }
      read_salary_grid: { Args: { p_session_token: string }; Returns: Json }
      save_salary_grid_entry: { Args: { p_session_token: string; p_entry: Json }; Returns: Json }
      read_pinned_contracts: {
        Args: { p_session_token: string }
        Returns: string[]
      }
      set_pinned_contract: {
        Args: { p_session_token: string; p_contract_id: string; p_pinned: boolean }
        Returns: string[]
      }
      sync_private_task: {
        Args: { p_session_token: string; p_request_id: string; p_operation: Json }
        Returns: string
      }
      sync_import_creations: {
        Args: { p_workspace_id: string; p_actor: string; p_rows: Json }
        Returns: Json
      }
      offline_workspace_changes: {
        Args: { p_workspace_id: string; p_cursor: string | null }
        Returns: Json
      }
      get_offline_workspace_revision: {
        Args: { p_session_token: string; p_workspace_id: string }
        Returns: string
      }

      sync_reference_change: {
        Args: { p_session_token: string; p_operation_id: string; p_workspace_id: string; p_change: Json };
        Returns: Json;
      };
      sync_pending_contract_list: {
        Args: { p_session_token: string; p_workspace_id: string; p_request_id: string; p_operation: Json; p_expected_lists: Json; p_expected_memberships: Json }
        Returns: string
      }
      sync_contract_list: {
        Args: { p_session_token: string; p_workspace_id: string; p_request_id: string; p_operation: Json; p_expected_lists: Json; p_expected_memberships: Json }
        Returns: string
      }
      read_contract_lists: {
        Args: { p_session_token: string; p_workspace_id: string }
        Returns: Json
      }
      mutate_contract_list: {
        Args: { p_session_token: string; p_workspace_id: string; p_operation: Json }
        Returns: string
      }
      change_app_user_password: {
        Args: {
          p_current_password: string
          p_new_password: string
          p_session_token: string
        }
        Returns: boolean
      }
      create_private_task: {
        Args: {
          p_assignee_id: string | null
          p_content: string
          p_session_token: string
        }
        Returns: string
      }
      create_task_session: {
        Args: {
          p_password: string
          p_user_id: string
        }
        Returns: string
      }
      delete_private_task: {
        Args: {
          p_session_token: string
          p_task_id: string
        }
        Returns: boolean
      }
      list_private_tasks: {
        Args: {
          p_session_token: string
        }
        Returns: {
          completed: boolean
          completed_at: string | null
          notes: string
          kind: string
          content: string
          created_at: string
          created_by: string
          created_by_name: string
          created_by_username: string
          id: string
          status: string
          updated_at: string
        }[]
      }
      list_task_recipients: {
        Args: {
          p_session_token: string
        }
        Returns: {
          full_name: string
          id: string
          username: string
        }[]
      }
      revoke_task_session: {
        Args: {
          p_session_token: string
        }
        Returns: boolean
      }
      set_private_task_completed: {
        Args: {
          p_completed: boolean
          p_session_token: string
          p_task_id: string
        }
        Returns: boolean
      }
      set_private_task_status: {
        Args: {
          p_session_token: string
          p_status: string
          p_task_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
