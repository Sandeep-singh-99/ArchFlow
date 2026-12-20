import ProjectAuthBoundary from "@/components/ProjectAuthBoundary";
import DashboardLoading from "./_components/DashboardLoading";
import React from 'react'
import DashboardProvider from './DashboardProvider'

export default function DashboardLayout({children}: {children: React.ReactNode}) {
  return (
    <ProjectAuthBoundary fallback={<DashboardLoading />}>
      <DashboardProvider>{children}</DashboardProvider>
    </ProjectAuthBoundary>
  )
}
