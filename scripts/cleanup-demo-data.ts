import 'dotenv/config'
import mongoose from 'mongoose'
import { connectDatabase } from '../server/db.js'
import { ActivityLog, Attachment, Comment, EmailOutbox, IngestionJob, LayoutOutput, Notification, ReporterProfile, Story, StoryRevision, Submission, User, WorkflowEvent } from '../server/models.js'

const apply = process.argv.includes('--apply')
const demoStoryIds = ['ST-1034', 'ST-1037', 'ST-1039', 'ST-1041', 'ST-1042']

async function main() {
  await connectDatabase()
  const [users, reporters, submissions, seededStories] = await Promise.all([
    User.find({ email: /@example\.test$/i }).select('_id email'),
    ReporterProfile.find({ email: /@example\.test$/i }).select('_id email'),
    Submission.find({ $or: [{ sourceMessageId: /^sim-/ }, { sourceType: 'simulated_email' }] }).select('_id story'),
    Story.find({ publicId: { $in: demoStoryIds } }).select('_id'),
  ])
  const userIds = users.map(user => user._id)
  const reporterIds = reporters.map(reporter => reporter._id)
  const submissionIds = submissions.map(submission => submission._id)
  const storyIds = [...new Map([...seededStories.map(story => [String(story._id), story._id]), ...submissions.flatMap(submission => submission.story ? [[String(submission.story), submission.story] as const] : [])]).values()]
  const targetIds = [...userIds, ...submissionIds, ...storyIds]
  const plan = {
    demoUsers: users.map(user => user.email),
    demoReporters: reporters.map(reporter => reporter.email),
    demoStories: storyIds.length,
    simulatedSubmissions: submissionIds.length,
    attachments: await Attachment.countDocuments({ $or: [{ story: { $in: storyIds } }, { submission: { $in: submissionIds } }] }),
    revisions: await StoryRevision.countDocuments({ story: { $in: storyIds } }),
    comments: await Comment.countDocuments({ story: { $in: storyIds } }),
    workflowEvents: await WorkflowEvent.countDocuments({ story: { $in: storyIds } }),
    layoutOutputs: await LayoutOutput.countDocuments({ story: { $in: storyIds } }),
    notifications: await Notification.countDocuments({ $or: [{ story: { $in: storyIds } }, { recipient: { $in: userIds } }] }),
    outbox: await EmailOutbox.countDocuments({ story: { $in: storyIds } }),
    ingestionJobs: await IngestionJob.countDocuments({ $or: [{ key: /^sim-/ }, { submission: { $in: submissionIds } }] }),
    activityLogs: await ActivityLog.countDocuments({ target: { $in: targetIds } }),
  }
  console.log(JSON.stringify(plan, null, 2))
  if (!apply) {
    console.log('Dry run only. Re-run with --apply to remove exactly these demo records.')
    return
  }
  await Promise.all([
    Attachment.deleteMany({ $or: [{ story: { $in: storyIds } }, { submission: { $in: submissionIds } }] }),
    StoryRevision.deleteMany({ story: { $in: storyIds } }),
    Comment.deleteMany({ story: { $in: storyIds } }),
    WorkflowEvent.deleteMany({ story: { $in: storyIds } }),
    LayoutOutput.deleteMany({ story: { $in: storyIds } }),
    Notification.deleteMany({ $or: [{ story: { $in: storyIds } }, { recipient: { $in: userIds } }] }),
    EmailOutbox.deleteMany({ story: { $in: storyIds } }),
    IngestionJob.deleteMany({ $or: [{ key: /^sim-/ }, { submission: { $in: submissionIds } }] }),
    ActivityLog.deleteMany({ target: { $in: targetIds } }),
  ])
  await Submission.deleteMany({ _id: { $in: submissionIds } })
  await Story.deleteMany({ _id: { $in: storyIds } })
  await ReporterProfile.deleteMany({ _id: { $in: reporterIds } })
  await User.deleteMany({ _id: { $in: userIds } })
  console.log('Demo records removed. Real Gmail imports, real staff accounts, desks, and Drive files were retained.')
}

main().finally(() => mongoose.disconnect())
