INSERT INTO workspace_events(workspace_id, actor_user_id, event_type, entity_type, entity_id, payload, created_at)
SELECT h.workspace_id, h.actor_user_id,
       CASE h.change_type WHEN 'created' THEN 'task.created' WHEN 'status_changed' THEN 'task.status_changed' ELSE 'task.updated' END,
       'task', h.task_id,
       jsonb_build_object('fromStatus', h.from_status, 'toStatus', h.to_status, 'details', h.details),
       h.created_at
FROM task_history h
ORDER BY h.created_at, h.id;

DROP TABLE task_history;

CREATE INDEX workspace_events_type_timeline_idx ON workspace_events(workspace_id, event_type, created_at DESC, id DESC);
CREATE INDEX workspace_events_agent_payload_idx ON workspace_events(workspace_id, (payload->>'agentId'), created_at DESC)
  WHERE payload ? 'agentId';
