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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      custom_events: {
        Row: {
          audience: string | null
          action_label: string | null
          category: string
          created_at: string
          created_by: string | null
          date: string
          day_categories: string[] | null
          description: string
          end_date: string | null
          id: string
          leave_status: string | null
          location: string
          owner_id: string | null
          person_name: string
          revision: number
          series_id: string
          short: string | null
          show_in: string[]
          speaker: string | null
          team_kind: string | null
          time: string
          title: string
          updated_at: string
          url: string | null
        }
        Insert: {
          audience?: string | null
          action_label?: string | null
          category: string
          created_at?: string
          created_by?: string | null
          date: string
          day_categories?: string[] | null
          description?: string
          end_date?: string | null
          id: string
          leave_status?: string | null
          location?: string
          owner_id?: string | null
          person_name?: string
          revision?: number
          series_id: string
          short?: string | null
          show_in?: string[]
          speaker?: string | null
          team_kind?: string | null
          time?: string
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          audience?: string | null
          action_label?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          date?: string
          day_categories?: string[] | null
          description?: string
          end_date?: string | null
          id?: string
          leave_status?: string | null
          location?: string
          owner_id?: string | null
          person_name?: string
          revision?: number
          series_id?: string
          short?: string | null
          show_in?: string[]
          speaker?: string | null
          team_kind?: string | null
          time?: string
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      event_categories: {
        Row: {
          category_group: string
          color: string
          created_at: string
          created_by: string | null
          id: string
          label: string
          text_theme: string
        }
        Insert: {
          category_group?: string
          color: string
          created_at?: string
          created_by?: string | null
          id: string
          label: string
          text_theme?: string
        }
        Update: {
          category_group?: string
          color?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          text_theme?: string
        }
        Relationships: []
      }
      event_deletions: {
        Row: {
          created_at: string
          created_by: string | null
          key: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          key: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          key?: string
        }
        Relationships: []
      }
      leave_notifications: {
        Row: {
          created_at: string
          dismissed_at: string | null
          end_date: string
          event_id: string
          id: string
          start_date: string
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          dismissed_at?: string | null
          end_date: string
          event_id: string
          id?: string
          start_date: string
          status: string
          user_id: string
        }
        Update: {
          created_at?: string
          dismissed_at?: string | null
          end_date?: string
          event_id?: string
          id?: string
          start_date?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_edit_events: { Args: { _user_id: string }; Returns: boolean }
      can_review_leave: { Args: never; Returns: boolean }
      delete_team_entry: { Args: { p_id: string }; Returns: undefined }
      get_removed_event_keys: { Args: never; Returns: string[] }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_team_member: { Args: never; Returns: boolean }
      is_verified_team_email: {
        Args: { p_confirmed: boolean; p_email: string }
        Returns: boolean
      }
      review_team_leave: {
        Args: { p_decision: string; p_id: string; p_revision: number }
        Returns: undefined
      }
      save_team_entry: {
        Args: {
          p_end: string
          p_id: string
          p_kind: string
          p_location: string
          p_name: string
          p_note: string
          p_owner?: string
          p_start: string
        }
        Returns: Json
      }
      team_member_directory: {
        Args: never
        Returns: {
          display_name: string
          user_id: string
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "editor" | "user"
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
    Enums: {
      app_role: ["admin", "editor", "user"],
    },
  },
} as const
