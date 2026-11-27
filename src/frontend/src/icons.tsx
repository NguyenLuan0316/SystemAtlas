import { Box, Boxes, Braces, Brackets, CircleHelp, FileCode2, Folder, Frame, Hexagon, Layers3, Monitor, Route, Workflow } from 'lucide-react';

export function KindIcon({ kind, size = 15 }: { kind: string; size?: number }) {
  const Icon = ({
    System: Layers3, Module: Boxes, Project: Folder, Solution: Layers3, Screen: Monitor, Feature: Hexagon, Action: Hexagon,
    Class: Box, Interface: Frame, Method: Braces, Constructor: Braces, Property: Brackets, Field: Brackets,
    File: FileCode2, Namespace: Folder, Endpoint: Workflow, Route, Unresolved: CircleHelp,
  } as Record<string, typeof Box>)[kind] ?? Box;
  return <Icon className={'kind kind-' + kind.toLowerCase()} size={size} aria-hidden />;
}

