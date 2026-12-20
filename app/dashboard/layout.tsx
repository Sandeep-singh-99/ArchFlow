import ProjectAuthBoundary from "@/components/ProjectAuthBoundary";
import React from 'react'
import DashboardProvider from './DashboardProvider'

export default function DashboardLayout({children}: {children: React.ReactNode}) {
  return (
    <ProjectAuthBoundary>
      <DashboardProvider>{children}</DashboardProvider>
    </ProjectAuthBoundary>
  )
}
