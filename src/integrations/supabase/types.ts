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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      analyses: {
        Row: {
          attempts: number
          cache_hit: boolean
          composite_hash: string | null
          created_at: string
          id: string
          job_description: string
          last_error: string | null
          next_retry_at: string | null
          org_id: string | null
          parsed_profile: Json | null
          priority_score: number
          resume_storage_path: string | null
          score_matrix: Json | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          cache_hit?: boolean
          composite_hash?: string | null
          created_at?: string
          id?: string
          job_description: string
          last_error?: string | null
          next_retry_at?: string | null
          org_id?: string | null
          parsed_profile?: Json | null
          priority_score?: number
          resume_storage_path?: string | null
          score_matrix?: Json | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          cache_hit?: boolean
          composite_hash?: string | null
          created_at?: string
          id?: string
          job_description?: string
          last_error?: string | null
          next_retry_at?: string | null
          org_id?: string | null
          parsed_profile?: Json | null
          priority_score?: number
          resume_storage_path?: string | null
          score_matrix?: Json | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "analyses_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
        }
        Update: {
          id?: string
          name?: string
        }
        Relationships: []
      }
      resume_ab_tests: {
        Row: {
          created_at: string
          id: string
          job_description: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job_description: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          job_description?: string
          user_id?: string
        }
        Relationships: []
      }
      resumes: {
        Row: {
          ab_test_id: string | null
          analysis: NonNullable<Json>
          ats_score: number
          created_at: string
          filename: string | null
          formatting_metrics: Json | null
          id: string
          job_description: string
          keyword_density: Json | null
          percentile: number | null
          percentile_benchmark_year: number | null
          resume_text: string
          role_slug: string | null
          user_id: string
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          ab_test_id?: string | null
          analysis: NonNullable<Json>
          ats_score: number
          created_at?: string
          filename?: string | null
          formatting_metrics?: Json | null
          id?: string
          job_description: string
          keyword_density?: Json | null
          percentile?: number | null
          percentile_benchmark_year?: number | null
          resume_text: string
          role_slug?: string | null
          user_id: string
          variant_label?: string | null
        }
        Update: {
          ab_test_id?: string | null
          analysis?: NonNullable<Json>
          ats_score?: number
          created_at?: string
          filename?: string | null
          formatting_metrics?: Json | null
          id?: string
          job_description?: string
          keyword_density?: Json | null
          percentile?: number | null
          percentile_benchmark_year?: number | null
          resume_text?: string
          role_slug?: string | null
          user_id?: string
          variant_label?: string | null
        }
        Relationships: []
      }
      role_market_benchmarks: {
        Row: {
          benchmark_year: number
          created_at: string
          id: string
          percentile_cut_points: NonNullable<Json>
          role_label: string
          role_slug: string
          sample_size: number | null
          source: string | null
        }
        ComputedFields: never
        Insert: {
          benchmark_year: number
          created_at?: string
          id?: string
          percentile_cut_points: NonNullable<Json>
          role_label: string
          role_slug: string
          sample_size?: number | null
          source?: string | null
        }
        Update: {
          benchmark_year?: number
          created_at?: string
          id?: string
          percentile_cut_points?: NonNullable<Json>
          role_label?: string
          role_slug?: string
          sample_size?: number | null
          source?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          org_id: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          org_id?: string | null
          role?: string
          user_id: string
        }
        Update: {
          org_id?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_assign_analysis_org: { Args: { _org_id: string }; Returns: boolean }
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
